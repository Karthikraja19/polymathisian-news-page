"""FastAPI companion service exposing POLYMATHISIAN hybrid ML endpoints & AI metrics."""

from __future__ import annotations

from contextlib import asynccontextmanager
from typing import Optional

from apscheduler.schedulers.background import BackgroundScheduler
from fastapi import FastAPI, HTTPException
from pydantic import BaseModel

from .config import get_settings
from .pipeline import HybridNewsroomPipeline

settings = get_settings()
pipeline = HybridNewsroomPipeline(settings)
scheduler = BackgroundScheduler(timezone="UTC")


@asynccontextmanager
async def lifespan(_app: FastAPI):
    for warning in settings.validate_for_production():
        print(f"[POLYMATHISIAN][WARN] {warning}")

    if not scheduler.running:
        scheduler.add_job(
            lambda: __import__("asyncio").run(pipeline.run_collection_cycle(trigger="scheduled")),
            trigger="interval",
            minutes=settings.fetch_interval_minutes,
            id="hybrid_rss_sweep",
            replace_existing=True,
            max_instances=1,
            coalesce=True,
        )
        scheduler.start()
    try:
        yield
    finally:
        if scheduler.running:
            scheduler.shutdown(wait=False)


app = FastAPI(title="POLYMATHISIAN Hybrid AI Engine", version="2.1.0", lifespan=lifespan)


class TransitionRequest(BaseModel):
    status: str
    note: str = ""


@app.get("/health")
def health():
    return {
        "status": "ok",
        "profile": settings.profile,
        "localLlmEnabled": settings.local_llm_enabled,
        "ollamaAvailable": pipeline.local_llm.is_available(),
        "embeddingsEnabled": settings.enable_embeddings,
        "finbertEnabled": settings.enable_finbert,
        "configWarnings": settings.validate_for_production(),
    }


@app.get("/metrics/ai")
def ai_metrics():
    return pipeline.storage.get_ai_monitoring().model_dump()


@app.post("/feeds/fetch")
async def fetch_feeds(force: bool = False):
    return await pipeline.run_collection_cycle(trigger="manual", force=force)


@app.post("/clusters/{cluster_id}/produce")
def produce_cluster(cluster_id: str):
    cluster = next((c for c in pipeline.storage.db["clusters"] if c.get("id") == cluster_id), None)
    if not cluster:
        raise HTTPException(status_code=404, detail="Cluster not found")
    return {"story": pipeline.produce_story_from_cluster(cluster)}


@app.get("/stories")
def list_stories(status: Optional[str] = None):
    stories = pipeline.storage.db["stories"]
    if status:
        stories = [s for s in stories if s.get("status") == status]
    return {"stories": stories}


@app.patch("/stories/{story_id}/transition")
def transition_story(story_id: str, body: TransitionRequest):
    try:
        return {"story": pipeline.publisher.transition_status(story_id, body.status, body.note)}
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
