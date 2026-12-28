"""Versioned FastAPI endpoints (/api/v1/*) for POLYMATHISIAN V2 intelligence service."""

from __future__ import annotations

from typing import Any, Dict, List

from fastapi import APIRouter

from intelligence.database.repository import IntelligenceRepository
from intelligence.editorial.claim_verifier import verify_article_claims
from intelligence.editorial.quality_check import validate_editorial_qa
from intelligence.models.model_manager import model_manager
from intelligence.processing.classifier import classify_article
from intelligence.processing.cleaner import clean_text
from intelligence.processing.clustering import cluster_articles
from intelligence.processing.event_detector import detect_event
from intelligence.research.research_brief import build_research_brief

router = APIRouter(prefix="/api/v1")
repo = IntelligenceRepository()


@router.get("/health")
def health() -> Dict[str, Any]:
    return {
        "status": "ok",
        "service": "polymathisian-intelligence",
        "version": "2.0.0",
        "external_api_required": False,
        "jobs": repo.get_job_counts(),
    }


@router.get("/models/status")
def models_status() -> Dict[str, Any]:
    return {"models": model_manager.status()}


@router.post("/sentiment")
def sentiment(payload: Dict[str, Any]) -> Dict[str, Any]:
    text = clean_text(str(payload.get("text") or payload.get("title") or ""))
    return model_manager.finbert.analyze(text)


@router.post("/entities")
def entities(payload: Dict[str, Any]) -> Dict[str, Any]:
    text = clean_text(str(payload.get("text") or payload.get("title") or ""))
    return model_manager.spacy.extract(text)


@router.post("/embeddings")
def embeddings(payload: Dict[str, Any]) -> Dict[str, Any]:
    texts = [clean_text(str(t)) for t in (payload.get("texts") or [])]
    vectors = model_manager.embeddings.encode(texts)
    return {
        "model": model_manager.embeddings.model_name,
        "loaded": model_manager.embeddings.loaded,
        "dimensions": len(vectors[0]) if vectors else 0,
        "vectors": vectors,
    }


@router.post("/classify")
def classify(payload: Dict[str, Any]) -> Dict[str, Any]:
    title = clean_text(str(payload.get("title", "")))
    summary = clean_text(str(payload.get("summary") or payload.get("content") or ""))
    feed_id = str(payload.get("feed_id", ""))
    result = classify_article(title, summary, feed_id)
    result["event_type"] = detect_event(title, summary)
    return result


@router.post("/process/article")
def process_article(payload: Dict[str, Any]) -> Dict[str, Any]:
    article_id = str(payload.get("article_id", ""))
    title = clean_text(str(payload.get("title", "")))
    content = clean_text(str(payload.get("content") or payload.get("summary") or ""))
    combined = f"{title}. {content}".strip()

    cls = classify_article(title, content, str(payload.get("feed_id", "")))
    ent = model_manager.spacy.extract(combined)
    sent = model_manager.finbert.analyze(combined)
    event_type = detect_event(title, content)
    vectors = model_manager.embeddings.encode([combined])

    if article_id:
        try:
            repo.save_sentiment(
                article_id=article_id,
                label=str(sent["sentiment"]),
                confidence=float(sent["confidence"]),
                positive=float(sent["positive"]),
                negative=float(sent["negative"]),
                neutral=float(sent["neutral"]),
                model_name=str(sent["model"]),
            )
            repo.save_article_entities(article_id, ent["mapped"])
            if vectors:
                repo.save_embedding(article_id, model_manager.embeddings.model_name, vectors[0])
            flat_entities = list(dict.fromkeys(ent["companies"] + ent["organisations"]))
            repo.mark_article_processed(article_id, cls["category"], flat_entities)
        except Exception:
            pass

    return {
        "article_id": article_id,
        "category": cls["category"],
        "event_type": event_type,
        "sentiment": sent,
        "entities": list(dict.fromkeys(ent["companies"] + ent["organisations"])),
        "mapped_entities": ent["mapped"],
        "processing_status": "completed",
    }


@router.post("/cluster")
def cluster(payload: Dict[str, Any]) -> Dict[str, Any]:
    articles: List[Dict[str, Any]] = list(payload.get("articles") or [])
    texts = [f"{a.get('title', '')}. {a.get('summary', '')}" for a in articles]
    vectors = model_manager.embeddings.encode(texts) if model_manager.embeddings.loaded else None
    groups = cluster_articles(articles, vectors)
    return {"clusters": groups, "semantic": bool(vectors)}


@router.post("/research/brief")
def research_brief(payload: Dict[str, Any]) -> Dict[str, Any]:
    return build_research_brief(payload)


@router.post("/editorial/verify")
def editorial_verify(payload: Dict[str, Any]) -> Dict[str, Any]:
    return verify_article_claims(payload)


@router.post("/editorial/validate")
def editorial_validate(payload: Dict[str, Any]) -> Dict[str, Any]:
    return validate_editorial_qa(payload)
