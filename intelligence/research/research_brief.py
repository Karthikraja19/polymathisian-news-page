"""Evidence pack and research brief builder replacing cloud LLM research agents."""

from __future__ import annotations

from typing import Any, Dict, List

from intelligence.finance.impact_analyzer import analyze_market_impact
from intelligence.finance.sector_mapper import map_sectors
from intelligence.models.model_manager import model_manager
from intelligence.processing.event_detector import detect_event


def build_research_brief(payload: Dict[str, Any]) -> Dict[str, Any]:
    topic_title = str(payload.get("topic_title", "")).strip()
    niche = str(payload.get("niche", "Finance"))
    region = str(payload.get("region", "Global"))
    category = str(payload.get("category", "Markets"))
    custom_angle = str(payload.get("custom_angle", "")).strip()
    sources: List[Dict[str, Any]] = list(payload.get("sources") or [])
    related_archive: List[Dict[str, Any]] = list(payload.get("related_archive") or [])

    combined_text = " ".join(f"{s.get('title', '')}. {s.get('summary', '')}" for s in sources)
    ner = model_manager.spacy.extract(combined_text)
    sentiment = model_manager.finbert.analyze(combined_text[:512])
    event_type = detect_event(topic_title, combined_text)
    sectors = map_sectors(event_type, ner["mapped"])

    max_authority = max((int(s.get("authorityScore", 70)) for s in sources), default=70)
    impact = analyze_market_impact(
        event_type=event_type,
        affected_sectors=sectors,
        sentiment_label=str(sentiment["sentiment"]),
        source_count=len(sources),
        max_authority=max_authority,
    )

    key_facts: List[str] = []
    timeline: List[str] = []
    publishers: List[str] = []
    gaps: List[str] = []

    for s in sources:
        pub = str(s.get("source", "Approved Source"))
        if pub not in publishers:
            publishers.append(pub)
        summary = " ".join(str(s.get("summary", "")).split())
        if summary:
            key_facts.append(f"{pub}: {summary[:220]}")
        else:
            key_facts.append(f"{pub} reported: {s.get('title', '')}")
            gaps.append(f"Headline-only snapshot from {pub}; full text requires review.")
        date_str = str(s.get("publishedAt") or "Recent")[:10]
        timeline.append(f"{date_str} — {pub}: {s.get('title', '')}")

    if len(sources) < 2:
        gaps.append("Single-source brief; verify against independent reporting if available.")
    gaps.append("Automated brief extracts from stored RSS snapshots only — not investigative reporting.")

    entity_names = ner["companies"] + ner["organisations"]
    if not entity_names:
        entity_names = [niche, region]

    confidence = impact["confidence"]
    return {
        "briefSummary": (
            f"Local intelligence brief ({event_type}) compiled from {len(sources)} source snapshot(s) "
            f"({', '.join(publishers[:4])}) | Sentiment: {sentiment['sentiment']} "
            f"({sentiment['confidence']}) | Sectors: {', '.join(sectors[:4]) or niche}."
        ),
        "storyAngle": (
            custom_angle
            or f"Examine the {event_type.lower()} implications of '{topic_title}' for {', '.join(sectors[:3]) or niche} across {region} and global desks."
        ),
        "keyFacts": key_facts[:8],
        "entities": list(dict.fromkeys(entity_names))[:12],
        "timeline": timeline[:8],
        "informationGaps": list(dict.fromkeys(gaps))[:6],
        "confidenceLevel": confidence,
        "relatedHeadlines": [
            {
                "title": str(a.get("title", "")),
                "source": str(a.get("source", "")),
                "url": str(a.get("url", "")),
            }
            for a in related_archive[:5]
        ],
    }
