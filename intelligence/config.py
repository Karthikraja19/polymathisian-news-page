"""Configuration for the POLYMATHISIAN V2 FastAPI intelligence service."""

from __future__ import annotations

import os
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent
DATA_DIR = Path(os.getenv("NEWSROOM_DATA_DIR", str(BASE_DIR / "data")))
SQLITE_DB_FILE = Path(os.getenv("NEWSROOM_SQLITE_FILE", str(DATA_DIR / "newsroom.db")))
LEGACY_JSON_FILE = Path(os.getenv("NEWSROOM_JSON_FILE", str(DATA_DIR / "newsroom.json")))
SCHEMA_FILE = Path(__file__).resolve().parent / "database" / "schema.sql"
COMPANY_MASTER_FILE = Path(
    os.getenv("COMPANY_MASTER_FILE", str(DATA_DIR / "company_master.json"))
)
EMBEDDINGS_DIR = DATA_DIR / "embeddings"
MODEL_CACHE_DIR = DATA_DIR / "model_cache"

# CPU-first allocation for RTX 3050 4GB VRAM / 16GB RAM laptop.
FINBERT_MODEL = os.getenv("FINBERT_MODEL", "ProsusAI/finbert")
FINBERT_DEVICE = os.getenv("FINBERT_DEVICE", "cpu")
SPACY_MODEL = os.getenv("SPACY_MODEL", "en_core_web_sm")
EMBEDDING_MODEL = os.getenv("EMBEDDING_MODEL", "all-MiniLM-L6-v2")
EMBEDDING_DEVICE = os.getenv("EMBEDDING_DEVICE", "cpu")

# Ollama local generative runtime (on-demand only).
OLLAMA_BASE_URL = os.getenv("OLLAMA_BASE_URL", "http://127.0.0.1:11434").rstrip("/")
LOCAL_LLM_MODEL = os.getenv("LOCAL_LLM_MODEL", "qwen2.5:3b")

# Security: bind strictly to localhost by default.
API_HOST = os.getenv("INTELLIGENCE_HOST", "127.0.0.1")
API_PORT = int(os.getenv("INTELLIGENCE_PORT", "8000"))

CATEGORIES = [
    "Monetary Policy",
    "Markets",
    "Banking",
    "Macroeconomics",
    "AI & Cloud",
    "Semiconductors",
    "Cybersecurity",
    "Corporate",
    "M&A & Deals",
    "Commodities",
    "Policy & Regulation",
    "Other",
]
