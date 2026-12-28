"""Map detected companies, regulators, and events to affected sectors."""

from __future__ import annotations

from typing import Any, Dict, List


_EVENT_SECTORS: Dict[str, List[str]] = {
    "Monetary policy": ["Banking", "NBFC", "Real Estate", "Fixed Income"],
    "Corporate earnings": ["Equities", "Capital Markets"],
    "M&A": ["Investment Banking", "Corporate"],
    "Regulatory": ["Financial Services", "Compliance"],
    "Market movement": ["Equities", "Asset Management"],
    "Commodities": ["Energy", "Metals & Mining", "Chemicals"],
    "Technology": ["AI & Cloud", "Semiconductors", "IT Services"],
}


def map_sectors(event_type: str, mapped_entities: List[Dict[str, Any]]) -> List[str]:
    sectors = list(_EVENT_SECTORS.get(event_type, []))
    for ent in mapped_entities:
        sec = ent.get("sector")
        if sec and sec not in sectors:
            sectors.append(sec)
    return sectors[:8]
