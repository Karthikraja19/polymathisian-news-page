"""Central lifecycle manager keeping CPU NLP models isolated from Ollama GPU VRAM."""

from __future__ import annotations

from typing import Any, Dict

from intelligence.models.embeddings import MiniLMEmbeddings
from intelligence.models.finbert import FinBertSentiment
from intelligence.models.spacy_ner import SpacyFinancialNER


class ModelManager:
    def __init__(self) -> None:
        self.finbert = FinBertSentiment()
        self.spacy = SpacyFinancialNER()
        self.embeddings = MiniLMEmbeddings()

    def status(self) -> Dict[str, Any]:
        return {
            "finbert": {
                "loaded": self.finbert.loaded,
                "model_name": self.finbert.model_name,
                "device": self.finbert.device,
            },
            "spacy": {
                "loaded": self.spacy.loaded,
                "model_name": self.spacy.model_name,
                "device": "cpu",
            },
            "embeddings": {
                "loaded": self.embeddings.loaded,
                "model_name": self.embeddings.model_name,
                "device": self.embeddings.device,
            },
        }


model_manager = ModelManager()
