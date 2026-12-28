"""Two-stage exact + semantic deduplication & clustering using all-MiniLM-L6-v2."""

from __future__ import annotations

import logging
import re
from typing import Any, Dict, List, Optional, Sequence, Tuple

from .config import Settings, get_settings
from .news_cleaner import STOPWORDS

logger = logging.getLogger(__name__)


def _lexical_tokens(text: str) -> set[str]:
    return {
        w
        for w in re.sub(r"[^a-z0-9\s]", " ", text.lower()).split()
        if len(w) >= 3 and w not in STOPWORDS
    }


def _jaccard(a: set[str], b: set[str]) -> float:
    if not a or not b:
        return 0.0
    inter = len(a & b)
    union = len(a | b)
    return inter / union if union else 0.0


def _cosine_similarity(vec_a: Sequence[float], vec_b: Sequence[float]) -> float:
    if len(vec_a) != len(vec_b) or not vec_a:
        return 0.0
    dot = sum(a * b for a, b in zip(vec_a, vec_b))
    norm_a = sum(a * a for a in vec_a) ** 0.5
    norm_b = sum(b * b for b in vec_b) ** 0.5
    if norm_a == 0.0 or norm_b == 0.0:
        return 0.0
    return dot / (norm_a * norm_b)


class DeduplicationService:
    """CPU-pinned Sentence Transformers clustering with deterministic lexical fallback."""

    def __init__(self, settings: Optional[Settings] = None) -> None:
        self.settings = settings or get_settings()
        self._embedder: Any = None
        self._embedder_failed = False
        self._retriever: Any = None
        self._retriever_failed = False

    def _load_embedder(self) -> Any:
        if not self.settings.enable_embeddings or self._embedder_failed:
            return None
        if self._embedder is None:
            try:
                from sentence_transformers import SentenceTransformer

                # Pin embeddings to CPU to reserve 4 GB RTX 3050 VRAM for Qwen 2.5 3B.
                self._embedder = SentenceTransformer(self.settings.embedding_model, device="cpu")
            except Exception as exc:  # noqa: BLE001
                logger.warning("Falling back to lexical deduplication (MiniLM unavailable): %s", exc)
                self._embedder_failed = True
                return None
        return self._embedder

    def _load_retriever(self) -> Any:
        if not self.settings.enable_bge_retrieval or self._retriever_failed:
            return None
        if self._retriever is None:
            try:
                from sentence_transformers import SentenceTransformer

                self._retriever = SentenceTransformer(self.settings.bge_model, device="cpu")
            except Exception as exc:  # noqa: BLE001
                logger.warning("Optional BGE-small retriever unavailable: %s", exc)
                self._retriever_failed = True
                return None
        return self._retriever

    def encode(self, texts: List[str]) -> Optional[List[List[float]]]:
        model = self._load_embedder()
        if model is None or not texts:
            return None
        try:
            vectors = model.encode(texts, normalize_embeddings=True, show_progress_bar=False)
            return [v.tolist() for v in vectors]
        except Exception as exc:  # noqa: BLE001
            logger.warning("Embedding encoding failed; using lexical fallback: %s", exc)
            return None

    def remove_exact_duplicates(self, articles: List[Dict[str, Any]]) -> Tuple[List[Dict[str, Any]], int]:
        seen_urls: set[str] = set()
        seen_hashes: set[str] = set()
        unique: List[Dict[str, Any]] = []
        removed = 0
        for art in articles:
            url = str(art.get("canonicalUrl") or "")
            snap = str(art.get("snapshotHash") or "")
            if (url and url in seen_urls) or (snap and snap in seen_hashes):
                removed += 1
                continue
            if url:
                seen_urls.add(url)
            if snap:
                seen_hashes.add(snap)
            unique.append(art)
        return unique, removed

    def cluster_articles(
        self,
        articles: List[Dict[str, Any]],
        existing_brief_map: Optional[Dict[str, str]] = None,
    ) -> List[Dict[str, Any]]:
        brief_map = existing_brief_map or {}
        ordered = sorted(
            articles,
            key=lambda a: str(a.get("publishedAt") or a.get("fetchedAt") or ""),
            reverse=True,
        )
        texts = [f"{a.get('title', '')}. {a.get('summary', '')[:240]}" for a in ordered]
        embeddings = self.encode(texts)

        buckets: List[Dict[str, Any]] = []
        for idx, art in enumerate(ordered):
            vec = embeddings[idx] if embeddings is not None else None
            tokens = _lexical_tokens(f"{art.get('title', '')} {' '.join(art.get('entities', []))}")
            matched_bucket: Optional[Dict[str, Any]] = None
            best_score = 0.0

            for bucket in buckets[-180:]:
                if bucket["lead"].get("niche") != art.get("niche"):
                    continue
                if vec is not None and bucket["vec"] is not None:
                    sim = _cosine_similarity(vec, bucket["vec"])
                    if sim >= self.settings.semantic_similarity_threshold and sim > best_score:
                        best_score = sim
                        matched_bucket = bucket
                else:
                    sim = _jaccard(tokens, bucket["tokens"])
                    shared_entities = len(set(art.get("entities", [])) & set(bucket["lead"].get("entities", [])))
                    if (sim >= 0.42 or (sim >= 0.28 and shared_entities >= 2)) and sim > best_score:
                        best_score = sim
                        matched_bucket = bucket

            if matched_bucket is not None:
                matched_bucket["members"].append(art)
                matched_bucket["tokens"] |= tokens
                art["clusterId"] = matched_bucket["id"]
            else:
                cid = f"clu-{str(art.get('id', idx))[:10]}"
                art["clusterId"] = cid
                buckets.append({"id": cid, "lead": art, "vec": vec, "tokens": set(tokens), "members": [art]})

        clusters: List[Dict[str, Any]] = []
        for bucket in buckets:
            ranked = sorted(
                bucket["members"],
                key=lambda m: (int(m.get("authorityScore") or 0), str(m.get("publishedAt") or "")),
                reverse=True,
            )
            rep = ranked[0]
            publishers = list(dict.fromkeys(str(m.get("source") or "") for m in ranked))
            entities = list(dict.fromkeys(e for m in ranked for e in (m.get("entities") or [])))[:8]
            latest_at = max(str(m.get("publishedAt") or m.get("fetchedAt") or "") for m in ranked)

            sent_labels = [m["sentiment"]["label"] for m in ranked if isinstance(m.get("sentiment"), dict) and m["sentiment"].get("label")]
            avg_sent = max(set(sent_labels), key=sent_labels.count) if sent_labels else None
            sent_confs = [float(m["sentiment"]["confidence"]) for m in ranked if isinstance(m.get("sentiment"), dict) and m["sentiment"].get("confidence") is not None]
            avg_conf = round(sum(sent_confs) / len(sent_confs), 3) if sent_confs else None

            clusters.append(
                {
                    "id": bucket["id"],
                    "leadTitle": rep.get("title", ""),
                    "leadArticleId": rep.get("id", ""),
                    "niche": rep.get("niche", "Finance"),
                    "region": rep.get("region", "Global"),
                    "category": rep.get("category", "Other"),
                    "articleIds": [m.get("id", "") for m in ranked],
                    "sourceCount": len(ranked),
                    "uniquePublishers": publishers,
                    "entities": entities,
                    "latestAt": latest_at,
                    "newsworthinessScore": int(rep.get("authorityScore") or 70),
                    "briefedStoryId": brief_map.get(bucket["id"]),
                    "avgSentiment": avg_sent,
                    "avgSentimentConfidence": avg_conf,
                }
            )
        return clusters

    def retrieve_related(
        self, query: str, corpus: List[Dict[str, Any]], top_k: int = 5
    ) -> List[Tuple[Dict[str, Any], float]]:
        """Optional BGE-small semantic retrieval (falls back to MiniLM or Jaccard)."""
        if not corpus or not query.strip():
            return []
        retriever = self._load_retriever() or self._load_embedder()
        texts = [f"{a.get('title', '')}. {a.get('summary', '')[:200]}" for a in corpus]
        if retriever is not None:
            try:
                q_vec = retriever.encode([query], normalize_embeddings=True, show_progress_bar=False)[0].tolist()
                c_vecs = retriever.encode(texts, normalize_embeddings=True, show_progress_bar=False)
                scored = [(corpus[i], _cosine_similarity(q_vec, c_vecs[i].tolist())) for i in range(len(corpus))]
                scored.sort(key=lambda pair: pair[1], reverse=True)
                return scored[:top_k]
            except Exception as exc:  # noqa: BLE001
                logger.warning("Semantic retrieval failed; using lexical fallback: %s", exc)

        q_tokens = _lexical_tokens(query)
        scored_lex = [(corpus[i], _jaccard(q_tokens, _lexical_tokens(texts[i]))) for i in range(len(corpus))]
        scored_lex.sort(key=lambda pair: pair[1], reverse=True)
        return scored_lex[:top_k]
