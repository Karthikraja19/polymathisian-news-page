"""Pre-download FinBERT, MiniLM, and verify spaCy en_core_web_sm for offline use."""

from __future__ import annotations

from intelligence.config import EMBEDDING_MODEL, FINBERT_MODEL, SPACY_MODEL


def main() -> None:
    print(f"Downloading {EMBEDDING_MODEL} (CPU)...")
    from sentence_transformers import SentenceTransformer

    SentenceTransformer(EMBEDDING_MODEL, device="cpu")

    print(f"Downloading {FINBERT_MODEL} (CPU)...")
    from transformers import AutoModelForSequenceClassification, AutoTokenizer

    AutoTokenizer.from_pretrained(FINBERT_MODEL)
    AutoModelForSequenceClassification.from_pretrained(FINBERT_MODEL)

    print(f"Checking spaCy model {SPACY_MODEL}...")
    import spacy

    spacy.load(SPACY_MODEL)
    print("All local NLP models are ready.")


if __name__ == "__main__":
    main()
