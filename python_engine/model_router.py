"""Modular model router: keeps Gemini replaceable with automatic local Qwen fallback."""

from __future__ import annotations

import logging
from typing import Any, Dict, Tuple

from .config import Settings, get_settings
from .gemini_editorial_service import GeminiEditorialService, GeminiQuotaError
from .local_llm_service import LocalLlmService
from .schemas import ExecutionProvider

logger = logging.getLogger(__name__)


class ModelRouter:
    """Routes each task to the lowest-cost capable provider with graceful fallback."""

    def __init__(
        self,
        local_llm: LocalLlmService,
        gemini: GeminiEditorialService,
        settings: Settings | None = None,
    ) -> None:
        self.local_llm = local_llm
        self.gemini = gemini
        self.settings = settings or get_settings()

    def run_research(self, story: Dict[str, Any]) -> Tuple[Dict[str, Any], ExecutionProvider, bool]:
        score = int(story.get("newsworthinessScore") or 0)
        use_cloud = score >= self.settings.min_importance_for_gemini

        if use_cloud:
            try:
                return self.gemini.research_story(story), "gemini", False
            except GeminiQuotaError as exc:
                logger.warning("Gemini quota exhausted during research; falling back: %s", exc)
                if not self.settings.gemini_allow_local_fallback:
                    raise

        # Fallback / low-priority path via Qwen 2.5 3B or deterministic synthesis.
        if self.local_llm.is_available():
            try:
                data = self.local_llm.generate_json(
                    system_prompt=(
                        "Return valid JSON with keys: briefSummary, storyAngle, keyFacts (list), "
                        "entities (list), timeline (list), informationGaps (list), confidenceLevel ('low'|'medium'|'high')."
                    ),
                    user_prompt=f"Topic: {story.get('topicTitle', '')}\nSources: {story.get('sourceSnapshots', [])}",
                    story_id=str(story.get("id", "")),
                    agent_id="local.research_fallback",
                    agent_name="Qwen 2.5 3B Research Fallback",
                    note="Local synthesis fallback",
                )
                return data, "local_ollama", use_cloud
            except Exception as exc:  # noqa: BLE001
                logger.warning("Local Qwen research fallback failed: %s", exc)

        snapshots = story.get("sourceSnapshots") or []
        return (
            {
                "briefSummary": f"Deterministic synthesis compiled from {len(snapshots)} source snapshot(s).",
                "storyAngle": f"Factual update on {story.get('topicTitle', '')}",
                "keyFacts": [str(s.get("title") or "") for s in snapshots[:5]],
                "entities": list(story.get("entities") or []),
                "timeline": [str(s.get("publishedAt") or "Unavailable") for s in snapshots[:3]],
                "informationGaps": ["Full article text unavailable; review original publisher links before publishing."],
                "confidenceLevel": "low",
            },
            "deterministic",
            use_cloud,
        )

    def run_draft(
        self, story: Dict[str, Any], research: Dict[str, Any]
    ) -> Tuple[Dict[str, Any], ExecutionProvider, bool]:
        score = int(story.get("newsworthinessScore") or 0)
        use_cloud = score >= self.settings.min_importance_for_gemini

        if use_cloud:
            try:
                return self.gemini.draft_article(story, research), "gemini", False
            except GeminiQuotaError as exc:
                logger.warning("Gemini quota exhausted during draft; falling back: %s", exc)
                if not self.settings.gemini_allow_local_fallback:
                    raise

        snapshots = story.get("sourceSnapshots") or []
        attributions = [
            {
                "sourceId": str(s.get("id", "")),
                "source": str(s.get("source", "")),
                "title": str(s.get("title", "")),
                "url": str(s.get("url", "")),
            }
            for s in snapshots
        ]

        if self.local_llm.is_available():
            try:
                data = self.local_llm.generate_json(
                    system_prompt=(
                        "Write an original, attributed financial news brief as JSON with keys: "
                        "headline, deck, kicker, byline, bodyParagraphs (list), keyTakeaways (list), "
                        "pullQuote, globalImplications (list), indiaImplications (list)."
                    ),
                    user_prompt=f"Research: {research}\nSources: {snapshots}",
                    story_id=str(story.get("id", "")),
                    agent_id="local.draft_fallback",
                    agent_name="Qwen 2.5 3B Draft Fallback",
                    note="Local draft fallback",
                )
                data.setdefault("sourceAttributions", attributions)
                return data, "local_ollama", use_cloud
            except Exception as exc:  # noqa: BLE001
                logger.warning("Local Qwen draft fallback failed: %s", exc)

        headline = str(story.get("topicTitle") or "POLYMATHISIAN Market Update")
        return (
            {
                "headline": headline,
                "deck": str(research.get("briefSummary") or headline),
                "kicker": f"{story.get('niche', 'Finance')} · {story.get('region', 'Global')}",
                "byline": "POLYMATHISIAN Newsroom",
                "bodyParagraphs": [
                    str(research.get("briefSummary") or headline),
                    "Further editorial synthesis is pending full review against the linked primary publisher reports.",
                ],
                "keyTakeaways": list(research.get("keyFacts") or [])[:4],
                "pullQuote": "",
                "globalImplications": [],
                "indiaImplications": [],
                "sourceAttributions": attributions,
            },
            "deterministic",
            use_cloud,
        )
