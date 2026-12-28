"""Local company, exchange, ticker, and regulator master dictionary."""

from __future__ import annotations

import json
import re
from pathlib import Path
from typing import Any, Dict, List

from intelligence.config import COMPANY_MASTER_FILE


class CompanyMaster:
    def __init__(self, path: Path | None = None) -> None:
        self.path = path or COMPANY_MASTER_FILE
        self.entries: List[Dict[str, Any]] = []
        if self.path.exists():
            try:
                self.entries = json.loads(self.path.read_text(encoding="utf-8"))
            except Exception:
                self.entries = []

    def match_text(self, text: str) -> List[Dict[str, Any]]:
        if not text:
            return []
        matches: List[Dict[str, Any]] = []
        seen = set()
        for entry in self.entries:
            name = entry.get("name", "")
            candidates = [name] + list(entry.get("aliases", []))
            for term in candidates:
                if not term:
                    continue
                # Word-boundary match avoids partial hits; skip ambiguous lowercase "apple".
                if term == "Apple" and not re.search(
                    r"\bApple\b(?:\s+(?:Inc|shares|stock|iPhone|CEO|earnings|Mac|AI|chip))",
                    text,
                ):
                    if not re.search(r"\b(?:AAPL|Apple Inc\.)\b", text):
                        continue
                if re.search(rf"\b{re.escape(term)}\b", text):
                    if name not in seen:
                        seen.add(name)
                        matches.append(
                            {
                                "name": name,
                                "type": entry.get("type", "company"),
                                "ticker": entry.get("ticker"),
                                "exchange": entry.get("exchange"),
                                "sector": entry.get("sector"),
                                "region": entry.get("region", "Global"),
                                "confidence": 0.95,
                            }
                        )
                    break
        return matches
