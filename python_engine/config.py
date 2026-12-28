"""Environment profiles, 11 approved RSS feeds, and hardware-aware settings."""

from __future__ import annotations

import os
from dataclasses import dataclass, field
from pathlib import Path
from typing import Dict, List, Literal

from dotenv import load_dotenv

load_dotenv()

DeploymentProfile = Literal["local_win", "prod_hybrid", "prod_gemini_fallback"]

BASE_DIR = Path(__file__).resolve().parent.parent
DEFAULT_DATA_DIR = Path(os.getenv("NEWSROOM_DATA_DIR", str(BASE_DIR / "data")))
DEFAULT_DB_FILE = Path(os.getenv("NEWSROOM_DB_FILE", str(DEFAULT_DATA_DIR / "newsroom.json")))


@dataclass(frozen=True)
class FeedConfig:
    id: str
    name: str
    url: str
    niche: Literal["Finance", "Technology", "Business"]
    region: Literal["Global", "India"]
    authority_score: int
    description: str


# Exact 11 approved feeds mirrored from server/config.ts.
FEEDS: List[FeedConfig] = [
    FeedConfig(
        id="fed-monetary",
        name="Federal Reserve — Monetary Policy",
        url="https://www.federalreserve.gov/feeds/press_monetary.xml",
        niche="Finance",
        region="Global",
        authority_score=98,
        description="Official FOMC statements, policy rate decisions, and press releases.",
    ),
    FeedConfig(
        id="ecb-press",
        name="European Central Bank — Press",
        url="https://www.ecb.europa.eu/rss/press.html",
        niche="Finance",
        region="Global",
        authority_score=96,
        description="Eurosystem monetary policy announcements and speeches.",
    ),
    FeedConfig(
        id="rbi-press",
        name="RBI — Press Releases",
        url="https://www.rbi.org.in/pressreleases_rss.xml",
        niche="Finance",
        region="India",
        authority_score=98,
        description="Reserve Bank of India regulatory circulars and MPC updates.",
    ),
    FeedConfig(
        id="sebi-rss",
        name="SEBI — Regulatory Feed",
        url="https://www.sebi.gov.in/sebirss.xml",
        niche="Finance",
        region="India",
        authority_score=95,
        description="Securities and Exchange Board of India orders and market guidelines.",
    ),
    FeedConfig(
        id="gnews-global-finance",
        name="Google News — Global Finance",
        url="https://news.google.com/rss/search?q=global+finance+OR+central+bank+OR+bond+markets&hl=en-US&gl=US&ceid=US:en",
        niche="Finance",
        region="Global",
        authority_score=76,
        description="Aggregated global capital markets, rates, and sovereign debt reporting.",
    ),
    FeedConfig(
        id="gnews-india-markets",
        name="Google News — Indian Markets",
        url="https://news.google.com/rss/search?q=Indian+stock+market+OR+Nifty+OR+Sensex+OR+RBI&hl=en-IN&gl=IN&ceid=IN:en",
        niche="Finance",
        region="India",
        authority_score=76,
        description="Aggregated NSE Nifty, BSE Sensex, rupee, and Indian equities coverage.",
    ),
    FeedConfig(
        id="gnews-ai-tech",
        name="Google News — AI & Cloud",
        url="https://news.google.com/rss/search?q=artificial+intelligence+OR+semiconductors+OR+cloud+computing&hl=en-US&gl=US&ceid=US:en",
        niche="Technology",
        region="Global",
        authority_score=78,
        description="Global frontier AI releases, chip manufacturing, and cloud infrastructure.",
    ),
    FeedConfig(
        id="gnews-india-tech",
        name="Google News — India Tech & AI",
        url="https://news.google.com/rss/search?q=India+AI+OR+semiconductor+mission+OR+Indian+IT+stocks+OR+Infosys+TCS&hl=en-IN&gl=IN&ceid=IN:en",
        niche="Technology",
        region="India",
        authority_score=76,
        description="Indian software exporters, AI policy, chip fabs, and digital infrastructure.",
    ),
    FeedConfig(
        id="ars-technica",
        name="Ars Technica — Technology",
        url="https://feeds.arstechnica.com/arstechnica/technology-lab",
        niche="Technology",
        region="Global",
        authority_score=84,
        description="Deep technical reporting on software, chips, security, and research.",
    ),
    FeedConfig(
        id="gnews-global-business",
        name="Google News — Global Corporate & M&A",
        url="https://news.google.com/rss/search?q=earnings+OR+merger+acquisition+OR+supply+chain+OR+IPO&hl=en-US&gl=US&ceid=US:en",
        niche="Business",
        region="Global",
        authority_score=76,
        description="Global corporate earnings, mergers, IPO filings, and trade developments.",
    ),
    FeedConfig(
        id="gnews-india-business",
        name="Google News — Indian Corporate",
        url="https://news.google.com/rss/search?q=Reliance+OR+Tata+OR+HDFC+OR+India+IPO+OR+quarterly+earnings&hl=en-IN&gl=IN&ceid=IN:en",
        niche="Business",
        region="India",
        authority_score=76,
        description="Major Indian conglomerates, corporate earnings, IPOs, and deal flow.",
    ),
]


CATEGORIES: List[str] = [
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

MODEL_PRICING_PER_1M: Dict[str, Dict[str, float]] = {
    "gemini-helium": {"input": 0.30, "output": 2.50},
    "gemini-3.5-flash-lite": {"input": 0.075, "output": 0.30},
    "qwen2.5:3b": {"input": 0.0, "output": 0.0},
    "ProsusAI/finbert": {"input": 0.0, "output": 0.0},
    "all-MiniLM-L6-v2": {"input": 0.0, "output": 0.0},
    "BAAI/bge-small-en-v1.5": {"input": 0.0, "output": 0.0},
    "deterministic": {"input": 0.0, "output": 0.0},
}


def _env_bool(name: str, default: bool) -> bool:
    raw = os.getenv(name)
    if raw is None:
        return default
    return raw.strip().lower() in {"1", "true", "yes", "on"}


def _env_float(name: str, default: float, minimum: float = 0.0) -> float:
    raw = os.getenv(name)
    if raw is None or raw.strip() == "":
        return default
    try:
        val = float(raw.strip())
    except ValueError:
        return default
    return max(minimum, val)


def _env_int(name: str, default: int, minimum: int = 0, maximum: int | None = None) -> int:
    raw = os.getenv(name)
    if raw is None or raw.strip() == "":
        return default
    try:
        val = int(float(raw.strip()))
    except ValueError:
        return default
    val = max(minimum, val)
    if maximum is not None:
        val = min(maximum, val)
    return val


@dataclass
class Settings:
    profile: DeploymentProfile = field(
        default_factory=lambda: os.getenv("DEPLOYMENT_PROFILE", "local_win")  # type: ignore[return-value]
    )
    data_dir: Path = DEFAULT_DATA_DIR
    db_file: Path = DEFAULT_DB_FILE
    fetch_interval_minutes: int = field(
        default_factory=lambda: max(5, int(os.getenv("FETCH_INTERVAL_MINUTES", "30")))
    )
    request_timeout_seconds: float = field(
        default_factory=lambda: float(os.getenv("REQUEST_TIMEOUT_SECONDS", "20"))
    )
    max_items_per_feed: int = 30
    max_stored_articles: int = 2000
    max_fetch_logs: int = 60
    max_agent_logs: int = 200
    max_ai_cache_entries: int = 200
    max_auto_revisions: int = 2
    circuit_breaker_threshold: int = 3
    circuit_breaker_cooldown_seconds: int = 45 * 60

    # Local / hosted open-weight LLM (Qwen 2.5 3B via Ollama)
    local_llm_enabled: bool = field(default_factory=lambda: _env_bool("LOCAL_LLM_ENABLED", True))
    ollama_base_url: str = field(
        default_factory=lambda: os.getenv("OLLAMA_BASE_URL", "http://127.0.0.1:11434").rstrip("/")
    )
    local_llm_model: str = field(
        default_factory=lambda: os.getenv("LOCAL_LLM_MODEL", "qwen2.5:3b")
    )
    local_llm_timeout_seconds: float = field(
        default_factory=lambda: float(os.getenv("LOCAL_LLM_TIMEOUT_SECONDS", "90"))
    )
    local_llm_num_ctx: int = field(
        default_factory=lambda: int(os.getenv("LOCAL_LLM_NUM_CTX", "4096"))
    )
    local_llm_force_cpu: bool = field(
        default_factory=lambda: _env_bool("LOCAL_LLM_FORCE_CPU", False)
    )
    min_free_vram_mb: int = field(
        default_factory=lambda: int(os.getenv("MIN_FREE_VRAM_MB", "2400"))
    )

    # Pretrained CPU-pinned models (keeps 4 GB RTX 3050 reserved for Qwen 2.5 3B)
    enable_embeddings: bool = field(default_factory=lambda: _env_bool("ENABLE_EMBEDDINGS", True))
    embedding_model: str = field(
        default_factory=lambda: os.getenv("EMBEDDING_MODEL", "all-MiniLM-L6-v2")
    )
    enable_bge_retrieval: bool = field(
        default_factory=lambda: _env_bool("ENABLE_BGE_RETRIEVAL", False)
    )
    bge_model: str = field(
        default_factory=lambda: os.getenv("BGE_MODEL", "BAAI/bge-small-en-v1.5")
    )
    semantic_similarity_threshold: float = field(
        default_factory=lambda: float(os.getenv("SEMANTIC_SIMILARITY_THRESHOLD", "0.78"))
    )
    enable_finbert: bool = field(default_factory=lambda: _env_bool("ENABLE_FINBERT", True))
    finbert_model: str = field(
        default_factory=lambda: os.getenv("FINBERT_MODEL", "ProsusAI/finbert")
    )

    # Gemini API optimization & budget guardrails
    gemini_api_key: str = field(default_factory=lambda: os.getenv("GEMINI_API_KEY", ""))
    gemini_model: str = field(default_factory=lambda: os.getenv("GEMINI_MODEL", "gemini-helium"))
    gemini_daily_budget_usd: float = field(
        default_factory=lambda: _env_float("GEMINI_DAILY_BUDGET_USD", 1.00, 0.0)
    )
    gemini_max_requests_per_day: int = field(
        default_factory=lambda: _env_int("GEMINI_MAX_REQUESTS_PER_DAY", 40, 0)
    )
    gemini_cache_ttl_hours: int = field(
        default_factory=lambda: _env_int("GEMINI_REQUEST_CACHE_TTL_HOURS", 24, 1)
    )
    gemini_max_retries: int = field(
        default_factory=lambda: _env_int("GEMINI_MAX_RETRIES", 2, 0, 5)
    )
    gemini_allow_local_fallback: bool = field(
        default_factory=lambda: _env_bool("GEMINI_ALLOW_LOCAL_FALLBACK", True)
    )
    min_importance_for_gemini: int = field(
        default_factory=lambda: _env_int("MIN_IMPORTANCE_FOR_GEMINI", 75, 0, 100)
    )

    def validate_for_production(self) -> List[str]:
        """Warn if Cloud Run / production config accidentally points to localhost."""
        warnings: List[str] = []
        if self.profile in {"prod_hybrid", "prod_gemini_fallback"} and self.local_llm_enabled:
            if "localhost" in self.ollama_base_url or "127.0.0.1" in self.ollama_base_url:
                warnings.append(
                    "Production profile cannot reach laptop localhost Ollama URL. "
                    "Set OLLAMA_BASE_URL to an external hosted endpoint or set LOCAL_LLM_ENABLED=false."
                )
        return warnings


def get_settings() -> Settings:
    return Settings()
