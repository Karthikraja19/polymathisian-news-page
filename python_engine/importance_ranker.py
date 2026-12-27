"""Deterministic importance ranking before escalating stories to Gemini."""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any, Dict, List


def score_article_importance(article: Dict[str, Any], cluster_source_count: int = 1) -> int:
    authority = int(article.get("authorityScore") or 70)
    entities = article.get("entities") or []
    corroboration_bonus = min(max(0, cluster_source_count - 1) * 8, 24)
    entity_bonus = min(len(entities) * 2, 8)

    # Freshness bonus
    freshness_bonus = 0
    raw_ts = article.get("publishedAt") or article.get("fetchedAt")
    if raw_ts:
        try:
            dt = datetime.fromisoformat(str(raw_ts).replace("Z", "+00:00"))
            age_hours = max(0.0, (datetime.now(timezone.utc) - dt).total_seconds() / 3600)
            if age_hours < 6:
                freshness_bonus = 12
            elif age_hours < 24:
                freshness_bonus = 6
        except ValueError:
            pass

    # Strong positive/negative FinBERT sentiment signals higher market impact.
    sentiment = article.get("sentiment") or {}
    sentiment_bonus = 0
    if sentiment and sentiment.get("label") in {"positive", "negative"}:
        conf = float(sentiment.get("confidence") or 0.0)
        if conf >= 0.70:
            sentiment_bonus = 6
        elif conf >= 0.55:
            sentiment_bonus = 3

    category = str(article.get("category") or "")
    policy_bonus = 4 if category in {"Monetary Policy", "Policy & Regulation", "M&A & Deals"} else 0

    total = round(
        authority * 0.55
        + corroboration_bonus
        + freshness_bonus
        + entity_bonus
        + sentiment_bonus
        + policy_bonus
    )
    return max(20, min(99, total))


def rank_clusters(
    clusters: List[Dict[str, Any]],
    articles_by_id: Dict[str, Dict[str, Any]],
    min_score_for_gemini: int = 75,
) -> List[Dict[str, Any]]:
    ranked: List[Dict[str, Any]] = []
    for cluster in clusters:
        members = [articles_by_id[aid] for aid in cluster.get("articleIds", []) if aid in articles_by_id]
        if not members:
            continue
        lead = max(members, key=lambda m: int(m.get("authorityScore") or 0))
        score = score_article_importance(lead, cluster_source_count=len(members))
        cluster["newsworthinessScore"] = score
        cluster["eligibleForGemini"] = score >= min_score_for_gemini
        for m in members:
            m["importanceScore"] = score
        ranked.append(cluster)

    ranked.sort(
        key=lambda c: (int(c.get("newsworthinessScore") or 0), int(c.get("sourceCount") or 1)),
        reverse=True,
    )
    return ranked
