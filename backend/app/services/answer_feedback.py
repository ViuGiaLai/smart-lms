"""Formative feedback only. Always use the server's reference answer."""
import httpx
from fastapi import HTTPException
from app.core.config import settings
from app.services.ai_quota import enforce_ai_quota


async def explain_answer(db, user, card, response):
    await enforce_ai_quota(db,user.id,"tutor")
    try:
        async with httpx.AsyncClient(timeout=35) as client:
            result = await client.post(settings.AI_SERVICE_URL.rstrip("/")+"/api/v1/summarizer/explain-card",
                json={"question":card["question"],"answer":card["answer"],"response":response},
                headers={**settings.ai_service_headers,"X-User-Id":str(user.id)})
            result.raise_for_status()
            return result.json()
    except (httpx.HTTPError,ValueError):
        raise HTTPException(503,"AI tạm thời chưa thể giải thích. Hãy xem đáp án trên thẻ.")
