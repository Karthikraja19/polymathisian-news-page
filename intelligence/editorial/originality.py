"""Verbatim n-gram originality checker against stored source snapshots."""

from __future__ import annotations

import re
from typing import Any, Dict, List, Set


def _words(text: str) -> List[str]:
    return re.findall(r"[a-z0-9']+", (text or "").lower())


def detect_verbatim_overlap(
    article: Dict[str, Any],
    sources: List[Dict[str, Any]],
    ngram_size: int = 6,
) -> List[str]:
    draft_text = " ".join(
        [str(article.get("headline", "")), str(article.get("deck", ""))]
        + [str(p) for p in (article.get("bodyParagraphs") or [])]
    )
    draft_tokens = _words(draft_text)
    if len(draft_tokens) < ngram_size:
        return []

    draft_ngrams: Set[str] = {
        " ".join(draft_tokens[i : i + ngram_size])
        for i in range(len(draft_tokens) - ngram_size + 1)
    }

    warnings: List[str] = []
    for src in sources:
        src_tokens = _words(f"{src.get('title', '')} {src.get('summary', '')}")
        if len(src_tokens) < ngram_size:
            continue
        for i in range(len(src_tokens) - ngram_size + 1):
            phrase = " ".join(src_tokens[i : i + ngram_size])
            if phrase in draft_ngrams:
                warnings.append(
                    f"Verbatim {ngram_size}-word overlap with {src.get('source', 'source')}: \"{phrase}\""
                )
                break
    return warnings
