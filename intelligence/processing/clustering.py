"""Combined semantic + lexical + entity news clustering."""

from __future__ import annotations

import re
from typing import Any, Dict, List, Set

from intelligence.models.embeddings import cosine_similarity

_STOPWORDS = {
    "the", "and", "for", "with", "that", "this", "from", "are", "was", "were",
    "into", "over", "after", "says", "said", "will", "has", "have", "about",
    "new", "more", "than", "amid", "its", "their", "your", "our", "out",
}


def tokenize(text: str) -> Set[str]:
    words = re.findall(r"[a-z0-9]{3,}", (text or "").lower())
    return {w for w in words if w not in _STOPWORDS}


def jaccard_similarity(a: Set[str], b: Set[str]) -> float:
    if not a or not b:
        return 0.0
    return len(a & b) / len(a | b)


def compute_article_similarity(
    a: Dict[str, Any],
    b: Dict[str, Any],
    vec_a: List[float] | None = None,
    vec_b: List[float] | None = None,
) -> float:
    lex = jaccard_similarity(
        tokenize(f"{a.get('title', '')} {a.get('summary', '')}"),
        tokenize(f"{b.get('title', '')} {b.get('summary', '')}"),
    )
    ents_a = {e.lower() for e in a.get("entities", [])}
    ents_b = {e.lower() for e in b.get("entities", [])}
    ent_bonus = 0.2 if (ents_a and ents_b and len(ents_a & ents_b) > 0) else 0.0
    sem = cosine_similarity(vec_a or [], vec_b or []) if (vec_a and vec_b) else 0.0
    if vec_a and vec_b:
        return min(1.0, sem * 0.6 + lex * 0.25 + ent_bonus)
    return min(1.0, lex * 0.8 + ent_bonus)


def cluster_articles(
    articles: List[Dict[str, Any]],
    embeddings: List[List[float]] | None = None,
    threshold: float = 0.48,
) -> List[List[str]]:
    groups: List[List[int]] = []
    for idx, art in enumerate(articles):
        vec_i = embeddings[idx] if (embeddings and idx < len(embeddings)) else None
        placed = False
        for group in groups:
            rep_idx = group[0]
            rep = articles[rep_idx]
            if art.get("niche") != rep.get("niche") or art.get("region") != rep.get("region"):
                continue
            vec_r = embeddings[rep_idx] if (embeddings and rep_idx < len(embeddings)) else None
            if compute_article_similarity(art, rep, vec_i, vec_r) >= threshold:
                group.append(idx)
                placed = True
                break
        if not placed:
            groups.append([idx])
    return [[str(articles[i].get("id", i)) for i in g] for g in groups]
