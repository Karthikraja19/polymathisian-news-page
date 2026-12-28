"""6-factor deterministic newsworthiness ranker (25/20/15/20/10/10 weights)."""

from __future__ import annotations

from typing import List


def compute_newsworthiness_score(
    max_authority: int,
    unique_publishers: int,
    freshness_score: float,
    niche: str,
    entity_count: int,
    event_type: str,
) -> int:
    authority_component = min(100.0, max(0.0, float(max_authority))) * 0.25
    corroboration_component = min(100.0, unique_publishers * 35.0) * 0.20
    freshness_component = min(100.0, max(0.0, freshness_score)) * 0.15
    financial_relevance = (90.0 if niche == "Finance" else 76.0) * 0.20
    entity_component = min(100.0, entity_count * 20.0) * 0.10
    high_sig_events = {"Monetary policy", "Regulatory", "M&A", "Corporate earnings"}
    event_component = (92.0 if event_type in high_sig_events else 68.0) * 0.10
    total = (
        authority_component
        + corroboration_component
        + freshness_component
        + financial_relevance
        + entity_component
        + event_component
    )
    return int(round(min(100.0, max(0.0, total))))
