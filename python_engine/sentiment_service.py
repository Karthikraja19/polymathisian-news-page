"""CPU-pinned FinBERT financial sentiment analysis with lightweight lexicon fallback."""

from __future__ import annotations

import logging
import re
from typing import Any, Dict, List, Optional

from .config import Settings, get_settings
from .schemas import SentimentLabel, SentimentResult

logger = logging.getLogger(__name__)

POSITIVE_TERMS = {
    "rally", "surge", "gain", "gains", "growth", "beat", "beats", "upgrade", "bullish",
    "profit", "record", "expansion", "strong", "boost", "recovery", "approval", "cut",
}
NEGATIVE_TERMS = {
    "fall", "falls", "drop", "plunge", "slump", "loss", "losses", "miss", "downgrade",
    "bearish", "recession", "default", "penalty", "fine", "breach", "selloff", "crash", "warning",
}


def _lexicon_sentiment(text: str) -> SentimentResult:
    words = re.findall(r"[a-z]+", text.lower())
    pos = sum(1 for w in words if w in POSITIVE_TERMS)
    neg = sum(1 for w in words if w in NEGATIVE_TERMS)
    if pos > neg:
        conf = min(0.85, round(0.55 + (pos - neg) * 0.08, 3))
        label: SentimentLabel = "positive"
        scores: Dict[SentimentLabel, float] = {
            "positive": conf,
            "negative": round((1 - conf) * 0.25, 3),
            "neutral": round((1 - conf) * 0.75, 3),
        }
    elif neg > pos:
        conf = min(0.85, round(0.55 + (neg - pos) * 0.08, 3))
        label = "negative"
        scores = {
            "positive": round((1 - conf) * 0.25, 3),
            "negative": conf,
            "neutral": round((1 - conf) * 0.75, 3),
        }
    else:
        label = "neutral"
        conf = 0.70
        scores = {"positive": 0.15, "negative": 0.15, "neutral": 0.70}

    return SentimentResult(
        label=label,
        confidence=conf,
        scores=scores,
        model="lexicon-fallback",
        fallback_used=True,
    )


class SentimentService:
    """Runs ProsusAI/finbert on CPU so GPU VRAM remains dedicated to Qwen 2.5 3B."""

    def __init__(self, settings: Optional[Settings] = None) -> None:
        self.settings = settings or get_settings()
        self._pipe: Any = None
        self._failed = False

    def _load_pipeline(self) -> Any:
        if not self.settings.enable_finbert or self._failed:
            return None
        if self._pipe is None:
            try:
                from transformers import pipeline

                # device=-1 pins FinBERT explicitly to CPU (~440 MB RAM).
                self._pipe = pipeline(
                    "sentiment-analysis",
                    model=self.settings.finbert_model,
                    tokenizer=self.settings.finbert_model,
                    device=-1,
                    top_k=None,
                )
            except Exception as exc:  # noqa: BLE001
                logger.warning("FinBERT unavailable; using financial lexicon fallback: %s", exc)
                self._failed = True
                return None
        return self._pipe

    def analyze(self, text: str) -> SentimentResult:
        return self.analyze_batch([text])[0]

    def analyze_batch(self, texts: List[str]) -> List[SentimentResult]:
        if not texts:
            return []
        pipe = self._load_pipeline()
        if pipe is None:
            return [_lexicon_sentiment(t) for t in texts]

        try:
            truncated = [t[:512] if t else "" for t in texts]
            outputs = pipe(truncated, batch_size=8, truncation=True)
            results: List[SentimentResult] = []
            for row in outputs:
                score_map: Dict[SentimentLabel, float] = {"positive": 0.0, "negative": 0.0, "neutral": 0.0}
                for entry in row:
                    raw_label = str(entry.get("label", "neutral")).lower()
                    if raw_label in score_map:
                        score_map[raw_label] = round(float(entry.get("score", 0.0)), 4)  # type: ignore[index]
                best_label: SentimentLabel = max(score_map, key=score_map.get)  # type: ignore[arg-type]
                results.append(
                    SentimentResult(
                        label=best_label,
                        confidence=score_map[best_label],
                        scores=score_map,
                        model=self.settings.finbert_model,
                        fallback_used=False,
                    )
                )
            return results
        except Exception as exc:  # noqa: BLE001
            logger.warning("FinBERT batch inference failed; falling back to lexicon: %s", exc)
            return [_lexicon_sentiment(t) for t in texts]
