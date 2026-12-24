from __future__ import annotations

from typing import AsyncGenerator

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.orm import DeclarativeBase

from app.core.config import settings

# ── Engine ──────
engine = create_async_engine(
    settings.DATABASE_URL,
    echo=settings.DATABASE_ECHO,
    pool_pre_ping=settings.DATABASE_POOL_PRE_PING,
    pool_recycle=settings.DATABASE_POOL_RECYCLE,
    # Reuse recently active connections first when the remote pooler expires idle ones.
    pool_use_lifo=True,
    pool_size=10,
    max_overflow=20,
)

# ── Session factory ───────
AsyncSessionLocal = async_sessionmaker(
    bind=engine,
    class_=AsyncSession,
    expire_on_commit=False,
    autoflush=False,
    autocommit=False,
)


# ── Base declarative class 
class Base(DeclarativeBase):
    pass


# ── pgvector extension registration ─
async def init_pgvector(conn):  # type: ignore[type-arg]
    """Register the pgvector type so asyncpg knows how to handle it."""
    from pgvector.asyncpg import register_vector  # type: ignore
    await register_vector(conn)


# ── Dependency ──
async def get_db() -> AsyncGenerator[AsyncSession, None]:
    """FastAPI dependency that yields an async database session."""
    async with AsyncSessionLocal() as session:
        try:
            yield session
            await session.commit()
        except Exception:
            await session.rollback()
            raise
        finally:
            await session.close()
