"""
SmartTutor LMS - AI Service Entry Point
FastAPI application chạy tại port 8001
Cung cấp các API cho: RAG Chatbot, Quiz Generation, Essay Grading, Summarization
"""

import asyncio
import secrets
import sys
import uvicorn
from contextlib import asynccontextmanager, suppress
from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from core.config import settings
from core.database import init_db, close_db
from routers import personal, rag, quiz, grader, summarizer, documents
import structlog

# Console Windows mặc định dùng cp1252, làm structlog ném UnicodeEncodeError khi log
# tiếng Việt (đặc biệt trong fallback Groq). Ép stdout/stderr sang UTF-8 ngay khi khởi động.
for _stream in (sys.stdout, sys.stderr):
    if hasattr(_stream, "reconfigure"):
        try:
            _stream.reconfigure(encoding="utf-8", errors="replace")
        except Exception:  # pragma: no cover - phụ thuộc môi trường
            pass

# Cấu hình logger
logger = structlog.get_logger(__name__)


async def recover_index(app: FastAPI):
    """Retry transient startup failures without blocking other tutor requests."""
    delay = 30
    while not app.state.vector_ready:
        await asyncio.sleep(delay)
        app.state.vector_ready = await init_db()
        delay = min(delay * 2, 600)


@asynccontextmanager
async def lifespan(app: FastAPI):
    """Lifecycle events: khởi động và dọn dẹp tài nguyên."""
    # Startup
    logger.info("Starting SmartTutor LMS AI Service...", version=settings.APP_VERSION)
    app.state.vector_ready = await init_db()
    logger.info("Vector store startup check", ready=app.state.vector_ready)
    recovery = asyncio.create_task(recover_index(app)) if not app.state.vector_ready else None
    try:
        yield
    finally:
        if recovery:
            recovery.cancel()
            with suppress(asyncio.CancelledError):
                await recovery
        logger.info("Shutting down AI Service...")
        await close_db()


# Khởi tạo FastAPI app
app = FastAPI(
    title=settings.APP_NAME,
    version=settings.APP_VERSION,
    description="AI Service cho SmartTutor LMS: RAG Chatbot, Quiz Generator, Essay Grader, Summarizer",
    docs_url="/docs",
    redoc_url="/redoc",
    lifespan=lifespan,
)

# ===== Bao mat noi bo =====
# Cac duong dan luon cong khai (khong doi internal API key), vi du healthcheck.
_PUBLIC_PATHS = {"/health"}


@app.middleware("http")
async def verify_internal_api_key(request: Request, call_next):
    """Chan moi truy cap tu ben ngoai khi INTERNAL_API_KEY duoc cau hinh.

    AI Service chi nen duoc goi boi Backend qua mang noi bo. Khi INTERNAL_API_KEY
    de rong thi tat kiem tra (tien cho dev/test cuc bo). So sanh theo thoi gian hang so.
    """
    expected = settings.INTERNAL_API_KEY
    if expected and request.url.path not in _PUBLIC_PATHS:
        provided = request.headers.get("X-Internal-Api-Key", "")
        if not secrets.compare_digest(provided, expected):
            return JSONResponse(
                status_code=401,
                content={"detail": "Unauthorized: thieu hoac sai internal API key"},
            )
    return await call_next(request)


# CORS Middleware (dat sau middleware API key de CORS bao ngoai cung, ap dung ca cho 401)
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.ALLOWED_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


# ===== Routers =====
app.include_router(personal.router, prefix="/api/v1/personal", tags=["Personal study"])
app.include_router(rag.router, prefix="/api/v1/rag", tags=["RAG Chatbot"])
app.include_router(quiz.router, prefix="/api/v1/quiz", tags=["Quiz Generator"])
app.include_router(grader.router, prefix="/api/v1/grader", tags=["Essay Grader"])
app.include_router(summarizer.router, prefix="/api/v1/summarizer", tags=["Summarizer"])
app.include_router(documents.router, prefix="/api/v1/documents", tags=["Documents"])



# ===== Health Check =====
@app.get("/health", tags=["Health"])
async def health_check():
    """Kiểm tra trạng thái hoạt động của service."""
    return JSONResponse(
        content={
            "status": "healthy" if getattr(app.state, "vector_ready", False) else "degraded",
            "vector_ready": getattr(app.state, "vector_ready", False),
            "service": settings.APP_NAME,
            "version": settings.APP_VERSION,
            "ai_provider": settings.AI_PROVIDER,
            # Metadata only; credentials and request telemetry are never exposed.
            "llm_model": settings.GEMINI_MODEL if settings.AI_PROVIDER == "gemini" else None,
        }
    )


@app.get("/", tags=["Root"])
async def root():
    """Root endpoint."""
    return {
        "message": "SmartTutor LMS AI Service is running",
        "docs": "/docs",
        "health": "/health",
    }


# ===== Exception Handlers =====
@app.exception_handler(Exception)
async def global_exception_handler(request, exc):
    logger.error("Unhandled exception", error_type=type(exc).__name__, path=request.url.path)
    return JSONResponse(
        status_code=500,
        content={"detail": "Internal server error"},
    )


if __name__ == "__main__":
    uvicorn.run(
        "main:app",
        host="0.0.0.0",
        port=settings.PORT,
        reload=settings.DEBUG,
        log_level=settings.LOG_LEVEL.lower(),
    )
