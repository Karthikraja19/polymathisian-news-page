"""ProsusAI/finbert sentiment wrapper with deterministic financial lexicon fallback."""

from __future__ import annotations

from typing import Dict

from intelligence.config import FINBERT_DEVICE, FINBERT_MODEL

_POS_TERMS = {
    "surge", "rally", "growth", "profit", "beat", "upgrade", "bullish",
    "expansion", "record", "gain", "strong", "boost", "approval", "cut",
}
_NEG_TERMS = {
    "plunge", "drop", "loss", "miss", "downgrade", "bearish", "default",
    "inflation", "selloff", "slump", "penalty", "fraud", "warning", "hike",
}


class FinBertSentiment:
    def __init__(self, model_name: str = FINBERT_MODEL, device: str = FINBERT_DEVICE) -> None:
        self.model_name = model_name
        self.device = device
        self._pipeline = None
        self.loaded = False

    def load(self) -> bool:
        if self.loaded:
            return True
        try:
            from transformers import pipeline

            dev_idx = 0 if self.device == "cuda" else -1
            self._pipeline = pipeline(
                "text-classification",
                model=self.model_name,
                top_k=None,
                device=dev_idx,
            )
            self.loaded = True
            return True
        except Exception:
            self._pipeline = None
            self.loaded = False
            return False

    def analyze(self, text: str) -> Dict[str, object]:
        snippet = (text or "")[:512].strip()
        if not snippet:
            return {
                "sentiment": "neutral",
                "confidence": 1.0,
                "positive": 0.0,
                "negative": 0.0,
                "neutral": 1.0,
                "model": "empty-input",
            }

        if self._pipeline is not None:
            try:
                raw_scores = self._pipeline(snippet)[0]
                scores = {"positive": 0.0, "negative": 0.0, "neutral": 0.0}
                for item in raw_scores:
                    lbl = str(item["label"]).lower()
                    if lbl in scores:
                        scores[lbl] = round(float(item["score"]), 4)
                top = max(scores, key=scores.get)
                return {
                    "sentiment": top,
                    "confidence": scores[top],
                    **scores,
                    "model": self.model_name,
                }
            except Exception:
                pass

        # Deterministic lexicon fallback when FinBERT weights aren't loaded.
        words = set(snippet.lower().replace(",", " ").replace(".", " ").split())
        pos = len(words & _POS_TERMS)
        neg = len(words & _NEG_TERMS)
        if pos > neg:
            p, n, u = 0.72, 0.08, 0.20
            lbl = "positive"
        elif neg > pos:
            p, n, u = 0.08, 0.72, 0.20
            lbl = "negative"
        else:
            p, n, u = 0.14, 0.14, 0.72
            lbl = "neutral"
        return {
            "sentiment": lbl,
            "confidence": max(p, n, u),
            "positive": p,
            "negative": n,
            "neutral": u,
            "model": "lexicon-fallback",
        }
