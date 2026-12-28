"""Deterministic SEO, FSM transitions, idempotent approval gate, and publishing service."""

from __future__ import annotations

import re
import uuid
from typing import Any, Dict, List

from .news_cleaner import detect_verbatim_overlap
from .storage import NewsroomStorage, utc_now_iso

ALLOWED_TRANSITIONS = {
    "approved",
    "revision_requested",
    "rejected",
    "scheduled",
    "published",
    "updated",
    "retracted",
    "human_review",
}


def generate_seo_metadata(story: Dict[str, Any]) -> Dict[str, Any]:
    article = story.get("article") or {}
    headline = str(article.get("headline") or story.get("topicTitle") or "POLYMATHISIAN Report")
    deck = str(article.get("deck") or "")
    slug = re.sub(r"[^a-z0-9\s-]", " ", headline.lower()).strip()
    slug = re.sub(r"\s+", "-", slug)
    slug = re.sub(r"-+", "-", slug)[:72].strip("-") or "polymathisian-report"

    keywords: List[str] = list(
        dict.fromkeys(
            [
                str(story.get("niche") or "Finance"),
                str(story.get("category") or "Markets"),
                str(story.get("region") or "Global"),
                *[str(e) for e in (story.get("research", {}).get("entities") or [])[:5]],
            ]
        )
    )[:8]

    return {
        "seoTitle": headline[:65],
        "metaDescription": (deck or headline)[:155],
        "slug": slug,
        "keywords": keywords,
        "socialExcerpt": (deck or headline)[:220],
        "newsSection": f"{story.get('niche', 'Finance')} · {story.get('region', 'Global')}",
    }


class PublishingService:
    def __init__(self, storage: NewsroomStorage) -> None:
        self.storage = storage

    def audit_originality(self, story: Dict[str, Any]) -> List[str]:
        article = story.get("article") or {}
        sources = [
            (str(s.get("source") or ""), f"{s.get('title', '')} {s.get('summary', '')}")
            for s in (story.get("sourceSnapshots") or [])
        ]
        return detect_verbatim_overlap(
            body_paragraphs=list(article.get("bodyParagraphs") or []),
            headline=str(article.get("headline") or ""),
            deck=str(article.get("deck") or ""),
            source_texts=sources,
            min_words=6,
        )

    def transition_status(self, story_id: str, new_status: str, note: str = "") -> Dict[str, Any]:
        if new_status not in ALLOWED_TRANSITIONS:
            raise ValueError(f"Invalid workflow status: {new_status}")

        story = self.storage.get_story(story_id)
        if story is None:
            raise KeyError(f"Story not found: {story_id}")

        if new_status in {"approved", "published"} and not story.get("article"):
            raise ValueError("Cannot approve or publish a story without an article draft.")

        clean_note = note.strip()[:800]
        if new_status in {"approved", "published"} and story.get("status") == new_status and clean_note == story.get("humanNotes", ""):
            return story

        now = utc_now_iso()
        story["status"] = new_status
        story["updatedAt"] = now
        if clean_note:
            story["humanNotes"] = clean_note
        if new_status == "published" and not story.get("publishedAt"):
            story["publishedAt"] = now
            story["scheduledFor"] = None
        if new_status == "retracted":
            story["retractedReason"] = clean_note or "Retracted pending editorial verification."

        story.setdefault("events", []).insert(
            0,
            {
                "id": uuid.uuid4().hex[:8],
                "type": "correction" if new_status == "updated" else new_status if new_status in {"approved", "revision_requested", "rejected", "scheduled", "published", "retracted"} else "status_change",
                "actor": "human_editor",
                "summary": f"Status updated to {new_status.replace('_', ' ')}",
                "note": clean_note,
                "timestamp": now,
            },
        )
        return self.storage.save_story(story)
