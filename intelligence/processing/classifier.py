"""Hybrid rules-first news category classifier."""

from __future__ import annotations

from typing import Dict, List, Tuple

_RULES: List[Tuple[str, List[str]]] = [
    ("Monetary Policy", ["interest rate", "rate cut", "rate hike", "repo rate", "mpc", "fomc", "monetary policy", "federal reserve", "ecb", "rbi", "central bank", "basis points"]),
    ("Semiconductors", ["semiconductor", "chip", "gpu", "tsmc", "nvidia", "fab", "foundry", "wafer", "intel", "amd", "broadcom"]),
    ("Cybersecurity", ["cyber", "breach", "ransomware", "vulnerability", "zero-day", "malware", "encryption", "hack"]),
    ("AI & Cloud", ["artificial intelligence", "ai model", "llm", "data center", "data centre", "cloud", "openai", "anthropic", "machine learning"]),
    ("M&A & Deals", ["merger", "acquisition", "acquires", "buyout", "takeover", "deal", "private equity", "joint venture", "ipo", "listing"]),
    ("Banking", ["bank", "nbfc", "lender", "credit", "deposit", "basel", "npa", "hdfc", "icici", "sbi", "jpmorgan", "goldman"]),
    ("Commodities", ["oil", "crude", "brent", "gold", "silver", "copper", "opec", "commodity", "natural gas", "lng"]),
    ("Policy & Regulation", ["sebi", "sec ", "regulation", "regulatory", "circular", "antitrust", "compliance", "tariff", "sanction", "legislation"]),
    ("Macroeconomics", ["inflation", "cpi", "wpi", "gdp", "recession", "payroll", "jobs", "unemployment", "fiscal", "deficit", "pmi", "rupee", "currency"]),
    ("Corporate", ["earnings", "quarterly", "revenue", "profit", "guidance", "dividend", "buyback", "ceo", "reliance", "tata", "infosys", "tcs", "apple", "microsoft"]),
    ("Markets", ["nifty", "sensex", "stock", "equities", "bond", "yield", "treasury", "wall street", "s&p", "nasdaq", "dow", "rally", "selloff", "fii", "dii", "etf"]),
]


def classify_article(title: str, summary: str, feed_id: str = "") -> Dict[str, str]:
    if feed_id in {"fed-monetary", "ecb-press"}:
        return {"category": "Monetary Policy", "method": "feed-rule"}
    if feed_id == "sebi-rss":
        return {"category": "Policy & Regulation", "method": "feed-rule"}
    haystack = f"{title} {summary}".lower()
    for category, terms in _RULES:
        if any(t in haystack for t in terms):
            return {"category": category, "method": "keyword-rule"}
    return {"category": "Other", "method": "default"}
