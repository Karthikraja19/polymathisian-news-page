"""spaCy NER wrapper (en_core_web_sm) combined with custom financial master dictionary."""

from __future__ import annotations

from typing import Any, Dict, List

from intelligence.config import SPACY_MODEL
from intelligence.finance.company_master import CompanyMaster


class SpacyFinancialNER:
    def __init__(self, model_name: str = SPACY_MODEL) -> None:
        self.model_name = model_name
        self._nlp = None
        self.loaded = False
        self.master = CompanyMaster()

    def load(self) -> bool:
        if self.loaded:
            return True
        try:
            import spacy

            self._nlp = spacy.load(self.model_name)
            self.loaded = True
            return True
        except Exception:
            self._nlp = None
            self.loaded = False
            return False

    def extract(self, text: str) -> Dict[str, Any]:
        companies: List[str] = []
        organisations: List[str] = []
        people: List[str] = []
        locations: List[str] = []
        mapped: List[Dict[str, Any]] = []
        seen = set()

        # 1. Custom NSE / Global financial dictionary match first (high precision).
        for match in self.master.match_text(text):
            name = match["name"]
            if name not in seen:
                seen.add(name)
                mapped.append(match)
                if match["type"] == "company":
                    companies.append(name)
                else:
                    organisations.append(name)

        # 2. Pretrained spaCy NER when installed.
        if self._nlp is not None:
            try:
                doc = self._nlp(text[:4000])
                for ent in doc.ents:
                    clean = ent.text.strip()
                    if not clean or clean in seen:
                        continue
                    if ent.label_ == "ORG":
                        seen.add(clean)
                        organisations.append(clean)
                        mapped.append(
                            {"name": clean, "type": "ORG", "ticker": None, "sector": None, "confidence": 0.75}
                        )
                    elif ent.label_ == "PERSON":
                        seen.add(clean)
                        people.append(clean)
                    elif ent.label_ in {"GPE", "LOC"}:
                        seen.add(clean)
                        locations.append(clean)
            except Exception:
                pass

        return {
            "companies": companies,
            "organisations": organisations,
            "people": people,
            "locations": locations,
            "mapped": mapped,
            "model": self.model_name if self.loaded else "financial-master-dict",
        }
