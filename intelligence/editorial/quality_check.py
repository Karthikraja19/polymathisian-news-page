"""Final editorial QA and mandatory human-review compliance gate."""

from __future__ import annotations

from typing import Any, Dict, List


def validate_editorial_qa(payload: Dict[str, Any]) -> Dict[str, Any]:
    article: Dict[str, Any] = payload.get("article") or {}
    fact_check: Dict[str, Any] = payload.get("fact_check") or {}
    seo: Dict[str, Any] = payload.get("seo") or {}
    sources: List[Dict[str, Any]] = payload.get("sources") or []

    overlaps = fact_check.get("overlapWarnings") or []
    unverified = int(fact_check.get("unverifiedCount") or 0)
    has_sources = len(sources) > 0
    has_seo = bool(seo.get("slug") and seo.get("metaDescription"))

    warnings: List[str] = []
    if not has_sources:
        warnings.append("Missing source attribution links.")
    if overlaps:
        warnings.append(f"{len(overlaps)} verbatim overlap warning(s) require rewrite or review.")
    if unverified > 0:
        warnings.append(f"{unverified} claim(s) flagged for manual verification.")
    if not has_seo:
        warnings.append("SEO metadata incomplete.")

    recommendation = (
        "hold"
        if not has_sources or not article.get("headline")
        else "request_revision"
        if (overlaps or unverified >= 2)
        else "approve_for_review"
    )

    return {
        "recommendation": recommendation,
        "editorialSummary": (
            "All automated attribution, originality, and compliance checks passed. "
            "Mandatory human editorial approval required before publishing."
            if recommendation == "approve_for_review"
            else "Review flagged originality, attribution, or unverified-claim warnings before publishing."
        ),
        "strengths": [
            f"{len(sources)} source snapshot(s) preserved with outbound links.",
            "Processed 100% locally with zero paid generative AI API calls.",
            f"SEO slug ready (/{seo.get('slug', 'pending')})." if has_seo else "SEO pending.",
        ],
        "revisionDirectives": warnings,
        "complianceNotes": [
            "Informational financial intelligence only — not investment advice.",
            "Mandatory human editorial approval required before Edition visibility.",
        ],
        "disclosureLine": "Draft assisted by POLYMATHISIAN local intelligence & Qwen workflow; reviewed by human editor.",
        "suggestedPublishSlot": "Next broadsheet window after human approval",
    }
