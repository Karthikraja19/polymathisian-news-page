"""CPU-pinned Sentence Transformers all-MiniLM-L6-v2 embeddings with cosine helper."""

from __future__ import annotations

import math
from typing import List

from intelligence.config import EMBEDDING_DEVICE, EMBEDDING_MODEL


def cosine_similarity(a: List[float], b: List[float]) -> float:
    if not a or not b or len(a) != len(b):
        return 0.0
    dot = sum(x * y for x, y in zip(a, b))
    na = math.sqrt(sum(x * x for x in a))
    nb = math.sqrt(sum(y * y for y in b))
    if na == 0.0 or nb == 0.0:
        return 0.0
    return dot / (na * nb)


class MiniLMEmbeddings:
    def __init__(self, model_name: str = EMBEDDING_MODEL, device: str = EMBEDDING_DEVICE) -> None:
        self.model_name = model_name
        self.device = device
        self._model = None
        self.loaded = False

    def load(self) -> bool:
        if self.loaded:
            return True
        try:
            from sentence_transformers import SentenceTransformer

            self._model = SentenceTransformer(self.model_name, device=self.device)
            self.loaded = True
            return True
        except Exception:
            self._model = None
            self.loaded = False
            return False

    def encode(self, texts: List[str]) -> List[List[float]]:
        if not texts:
            return []
        if self._model is not None:
            try:
                vectors = self._model.encode(texts, normalize_embeddings=True)
                return [vec.tolist() for vec in vectors]
            except Exception:
                pass
        return []
