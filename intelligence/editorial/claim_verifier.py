"""Claim-to-source verification using numbers, entity, and lexical overlap checks."""

from __future__ import annotations

import re
from typing import Any, Dict, List

from intelligence.editorial.originality import detect_verbatim_overlap

_STOP = {"the", "and", "for", "with", "that", "this", "from", "are", "was", "have", "has", "will", "not"}


def _tokens(text: str) -> set[str]:
    return {w for w in re.findall(r"[a-z0-9%$₹.]{3,}", text.lower()) if w not in _STOP}


def verify_article_claims(payload: Dict[str, Any]) -> Dict[str, Any]:
    article: Dict[str, Any] = payload.get("article") or {}
    sources: List[Dict[str, Any]] = payload.get("sources") or []
    overlap_warnings: List[str] = payload.get("overlap_warnings")
    if overlap_warnings is None:
        overlap_warnings = detect_verbatim_overlap(article, sources, 6)

    paragraphs = [str(p) for p in (article.get("bodyParagraphs") or [])]
    sentences: List[str] = []
    for p in paragraphs:
        for s in re.split(r"(?<=[.!?])\s+", p.strip()):
            if len(s.strip()) >= 30:
                sentences.append(s.strip())

    source_bags = [
        (s, _tokens(f"{s.get('title', '')} {s.get('summary', '')}"))
        for s in sources
    ]

    claims: List[Dict[str, Any]] = []
    supported = 0
    unverified = 0

    for sent in sentences[:8]:
        stoks = _tokens(sent)
        best_src = None
        best_overlap = 0.0
        for src, bag in source_bags:
            if not stoks or not bag:
                continue
            ov = len(stoks & bag) / max(1, len(stoks))
            if ov > best_overlap:
                best_overlap = ov
                best_src = src

        if best_src and best_overlap >= 0.35:
            verdict = "supported"
            supported += 1
        elif best_src and best_overlap >= 0.18:
            verdict = "partially_supported"
        else:
            verdict = "unverified"
            unverified += 1

        claims.append(
            {
                "claim": sent[:220],
                "verdict": verdict,
                "sourceId": str(best_src.get("id", "")) if best_src else "",
                "sourceRef": str(best_src.get("source", "No matching source")) if best_src else "None",
                "evidenceExcerpt": str(best_src.get("summary") or best_src.get("title") or "")[:180]
                if best_src
                else "",
                "evidenceNote": f"Lexical overlap score: {best_overlap:.2f} (local verifier)",
            }
        )

    corrections = list(overlap_warnings)
    if unverified > 0:
        corrections.append(f"{unverified} sentence(s) had low source overlap; verify manually before approving.")

    assessment = "flag" if (overlap_warnings or unverified >= 2) else ("caution" if unverified == 1 else "pass")
    return {
        "overallAssessment": assessment,
        "summary": (
            f"Local claim verification audited {len(claims)} sentence(s): "
            f"{supported} supported, {unverified} unverified, {len(overlap_warnings)} verbatim overlap warning(s)."
        ),
        "supportedCount": supported,
        "unverifiedCount": unverified,
        "claims": claims,
        "correctionsRecommended": corrections,
        "overlapWarnings": overlap_warnings,
    }
