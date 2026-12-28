"""Potential market impact assessment (explicitly informational, never price prediction)."""

from __future__ import annotations

from typing import Any, Dict, List


def analyze_market_impact(
    event_type: str,
    affected_sectors: List[str],
    sentiment_label: str,
    source_count: int,
    max_authority: int,
) -> Dict[str, Any]:
    confidence = (
        "high"
        if source_count >= 2 and max_authority >= 85
        else "medium"
        if source_count >= 2 or max_authority >= 80
        else "low"
    )
    return {
        "event": event_type,
        "affected_sectors": affected_sectors,
        "market_signal": sentiment_label,
        "confidence": confidence,
        "framing": "potential_market_impact_assessment",
        "note": "Directional sentiment indicator derived from stored sources; not a stock return prediction.",
    }
