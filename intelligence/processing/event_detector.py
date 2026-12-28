"""Financial event taxonomy detector."""

from __future__ import annotations

from typing import Dict, List, Tuple

_EVENT_RULES: List[Tuple[str, List[str]]] = [
    ("Monetary policy", ["repo rate", "fomc", "interest rate", "rate cut", "rate hike", "monetary policy", "central bank", "ecb", "rbi", "federal reserve"]),
    ("Corporate earnings", ["earnings", "quarterly profit", "revenue", "eps", "q1", "q2", "q3", "q4", "guidance", "net income"]),
    ("M&A", ["merger", "acquisition", "acquires", "takeover", "buyout", "joint venture", "stake"]),
    ("Regulatory", ["sebi", "sec ", "circular", "compliance", "penalty", "order", "guideline", "antitrust", "regulation"]),
    ("Market movement", ["nifty", "sensex", "nasdaq", "s&p", "dow", "rally", "selloff", "bond yield"]),
    ("Commodities", ["crude", "brent", "gold", "silver", "copper", "natural gas", "opec"]),
    ("Technology", ["ai", "semiconductor", "chip", "cloud", "gpu", "cybersecurity"]),
]


def detect_event(title: str, summary: str) -> str:
    haystack = f"{title} {summary}".lower()
    for event_type, terms in _EVENT_RULES:
        if any(t in haystack for t in terms):
            return event_type
    return "General"
