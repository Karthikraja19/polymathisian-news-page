"""Deterministic HTML cleaning, URL canonicalization, hashing, and rule helpers."""

from __future__ import annotations

import hashlib
import html
import re
from datetime import datetime, timezone
from typing import List, Optional, Set
from urllib.parse import parse_qsl, urlencode, urlparse, urlunparse

DROP_QUERY_PARAMS = {
    "utm_source",
    "utm_medium",
    "utm_campaign",
    "utm_term",
    "utm_content",
    "fbclid",
    "gclid",
    "oc",
    "ref",
    "source",
}

KNOWN_ENTITIES: List[str] = [
    "Federal Reserve", "Fed", "FOMC", "ECB", "RBI", "SEBI", "SEC", "IMF", "OPEC",
    "Nifty", "Sensex", "NSE", "BSE", "S&P 500", "Nasdaq", "Treasury", "Rupee", "Dollar",
    "Nvidia", "TSMC", "Intel", "AMD", "Apple", "Microsoft", "Google", "Meta", "Amazon",
    "OpenAI", "Anthropic", "Infosys", "TCS", "Wipro", "HDFC", "ICICI", "SBI", "Reliance",
    "Tata", "JPMorgan", "Goldman Sachs", "Morgan Stanley", "BlackRock",
]

CATEGORY_KEYWORDS = [
    ("Monetary Policy", ["interest rate", "rate cut", "rate hike", "repo rate", "mpc", "fomc", "monetary policy", "federal reserve", "ecb", "rbi", "central bank", "basis points", "liquidity"]),
    ("Semiconductors", ["semiconductor", "chip", "gpu", "tsmc", "nvidia", "fab", "foundry", "wafer", "intel", "amd", "broadcom"]),
    ("Cybersecurity", ["cyber", "breach", "ransomware", "vulnerability", "zero-day", "malware", "encryption", "hack"]),
    ("AI & Cloud", ["artificial intelligence", "ai model", "llm", "data center", "data centre", "cloud", "openai", "gemini", "anthropic", "compute", "machine learning"]),
    ("M&A & Deals", ["merger", "acquisition", "acquires", "buyout", "takeover", "deal", "private equity", "joint venture", "ipo", "listing"]),
    ("Banking", ["bank", "nbfc", "lender", "credit", "deposit", "capital ratio", "basel", "npa", "hdfc", "icici", "sbi", "jpmorgan", "goldman", "banking"]),
    ("Commodities", ["oil", "crude", "brent", "gold", "silver", "copper", "opec", "commodity", "natural gas", "lng", "bullion"]),
    ("Policy & Regulation", ["sebi", "sec ", "regulation", "regulatory", "circular", "antitrust", "compliance", "tariff", "sanction", "legislation"]),
    ("Macroeconomics", ["inflation", "cpi", "wpi", "gdp", "recession", "payroll", "jobs", "unemployment", "fiscal", "deficit", "pmi", "rupee", "dollar", "currency", "economy"]),
    ("Corporate", ["earnings", "quarterly", "revenue", "profit", "guidance", "dividend", "buyback", "ceo", "reliance", "tata", "infosys", "tcs", "apple", "microsoft"]),
    ("Markets", ["nifty", "sensex", "stock", "equities", "bond", "yield", "treasury", "wall street", "s&p", "nasdaq", "dow", "rally", "selloff", "fii", "dii", "bse", "nse", "etf"]),
]

STOPWORDS: Set[str] = {
    "the", "and", "for", "that", "with", "this", "from", "are", "was", "were", "will",
    "has", "have", "had", "not", "but", "about", "into", "over", "after", "before",
    "says", "said", "new", "more", "amid", "how", "why", "what", "when", "where",
    "its", "their", "your", "our", "out", "off", "per", "via", "than", "may", "can",
    "could", "would", "should", "also", "been", "being", "year", "years", "week",
    "month", "today", "news", "report", "reports", "update", "market", "markets",
    "global", "india", "indian", "stock", "stocks", "shares", "share", "percent",
}


def clean_html(raw: str, max_len: int = 700) -> str:
    if not raw:
        return ""
    stripped = re.sub(r"<(script|style)[^>]*>.*?</\1>", " ", raw, flags=re.IGNORECASE | re.DOTALL)
    stripped = re.sub(r"<[^>]+>", " ", stripped)
    unescaped = html.unescape(stripped)
    collapsed = re.sub(r"\s+", " ", unescaped).strip()
    return collapsed[:max_len]


def is_safe_http_url(url: str) -> bool:
    try:
        parsed = urlparse(url.strip())
        return parsed.scheme in {"http", "https"} and bool(parsed.netloc)
    except ValueError:
        return False


def canonicalize_url(raw_url: str) -> str:
    try:
        parsed = urlparse(raw_url.strip())
        filtered_params = [
            (k, v) for k, v in parse_qsl(parsed.query, keep_blank_values=False) if k.lower() not in DROP_QUERY_PARAMS
        ]
        cleaned = urlunparse(
            (parsed.scheme.lower(), parsed.netloc.lower(), parsed.path.rstrip("/"), "", urlencode(filtered_params), "")
        )
        return cleaned.rstrip("/").lower()
    except ValueError:
        return raw_url.strip().lower()


def create_article_id(canonical_url: str, title: str) -> str:
    digest = hashlib.sha256(f"{canonical_url}|{title.strip().lower()}".encode("utf-8")).hexdigest()
    return digest[:16]


def compute_snapshot_hash(title: str, summary: str, canonical_url: str) -> str:
    payload = f"{canonical_url}|{title.strip()}|{summary.strip()}"
    return hashlib.sha256(payload.encode("utf-8")).hexdigest()[:20]


def normalize_date(raw: Optional[str]) -> Optional[str]:
    if not raw:
        return None
    text = raw.strip()
    try:
        dt = datetime.fromisoformat(text.replace("Z", "+00:00"))
        return dt.astimezone(timezone.utc).isoformat().replace("+00:00", "Z")
    except ValueError:
        pass
    try:
        from email.utils import parsedate_to_datetime

        dt = parsedate_to_datetime(text)
        return dt.astimezone(timezone.utc).isoformat().replace("+00:00", "Z")
    except (TypeError, ValueError):
        return None


def extract_entities_rule_based(title: str, summary: str) -> List[str]:
    combined = f"{title} {summary}"
    found: List[str] = []
    for entity in KNOWN_ENTITIES:
        pattern = r"\b" + re.escape(entity) + r"\b"
        if re.search(pattern, combined, flags=re.IGNORECASE):
            found.append(entity)
    return list(dict.fromkeys(found))[:8]


def classify_category_rule_based(title: str, summary: str, feed_id: str = "") -> str:
    if feed_id in {"fed-monetary", "ecb-press"}:
        return "Monetary Policy"
    if feed_id == "sebi-rss":
        return "Policy & Regulation"
    haystack = f"{title} {summary}".lower()
    for category, terms in CATEGORY_KEYWORDS:
        if any(term in haystack for term in terms):
            return category
    return "Other"


def detect_verbatim_overlap(
    body_paragraphs: List[str],
    headline: str,
    deck: str,
    source_texts: List[tuple[str, str]],
    min_words: int = 6,
) -> List[str]:
    """Deterministic n-gram anti-plagiarism detector ignoring attributed quotes."""

    def _words(t: str) -> List[str]:
        return [w for w in re.sub(r"[^a-z0-9\s]", " ", t.lower()).split() if w]

    def _strip_quotes(t: str) -> str:
        return re.sub(r'["“][^"”]{1,300}["”]', " ", t)

    source_ngrams: dict[str, str] = {}
    for source_name, corpus in source_texts:
        tokens = _words(corpus)
        for i in range(max(0, len(tokens) - min_words + 1)):
            gram = " ".join(tokens[i : i + min_words])
            source_ngrams.setdefault(gram, source_name)

    if not source_ngrams:
        return []

    warnings: List[str] = []
    seen: Set[str] = set()
    sections = [("Headline", headline), ("Deck", deck)] + [
        (f"Paragraph {idx + 1}", p) for idx, p in enumerate(body_paragraphs)
    ]
    for label, text in sections:
        tokens = _words(_strip_quotes(text))
        for i in range(max(0, len(tokens) - min_words + 1)):
            gram = " ".join(tokens[i : i + min_words])
            if gram in source_ngrams and gram not in seen:
                seen.add(gram)
                warnings.append(
                    f'{label} overlaps verbatim with {source_ngrams[gram]} ("{gram}") — rewrite originally.'
                )
                if len(warnings) >= 6:
                    return warnings
    return warnings
