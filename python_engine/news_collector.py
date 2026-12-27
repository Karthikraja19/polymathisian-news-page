"""Parallel RSS/Atom news collector with per-feed circuit breakers."""

from __future__ import annotations

import asyncio
import time
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Literal

import feedparser
import httpx

from .config import FEEDS, FeedConfig, Settings, get_settings
from .news_cleaner import (
    canonicalize_url,
    classify_category_rule_based,
    clean_html,
    compute_snapshot_hash,
    create_article_id,
    extract_entities_rule_based,
    is_safe_http_url,
    normalize_date,
)
from .schemas import FetchLogRecord
from .storage import NewsroomStorage, utc_now_iso


def parse_feed_xml(xml_text: str, feed: FeedConfig, fetched_at: str, max_items: int = 30) -> List[Dict[str, Any]]:
    parsed = feedparser.parse(xml_text)
    articles: List[Dict[str, Any]] = []

    for entry in parsed.entries[:max_items]:
        raw_title = clean_html(str(entry.get("title", "")))
        url = str(entry.get("link", "")).strip()
        if not raw_title or not url or not is_safe_http_url(url):
            continue

        title = raw_title
        source = feed.name
        source_node = entry.get("source")
        if isinstance(source_node, dict) and source_node.get("title"):
            source = clean_html(str(source_node["title"])) or feed.name

        if feed.id.startswith("gnews-") and " - " in raw_title:
            idx = raw_title.rfind(" - ")
            suffix = raw_title[idx + 3 :].strip()
            if idx > 18 and 0 < len(suffix) <= 50:
                title = raw_title[:idx].strip()
                if not isinstance(source_node, dict):
                    source = suffix

        summary = clean_html(str(entry.get("summary") or entry.get("description") or ""))
        published_at = normalize_date(
            str(entry.get("published") or entry.get("updated") or "")
        )
        canonical_url = canonicalize_url(url)

        articles.append(
            {
                "id": create_article_id(canonical_url, title),
                "title": title,
                "url": url,
                "canonicalUrl": canonical_url,
                "source": source,
                "feedId": feed.id,
                "niche": feed.niche,
                "region": feed.region,
                "category": classify_category_rule_based(title, summary, feed.id),
                "authorityScore": feed.authority_score,
                "publishedAt": published_at,
                "fetchedAt": fetched_at,
                "summary": summary,
                "snapshotHash": compute_snapshot_hash(title, summary, canonical_url),
                "entities": extract_entities_rule_based(title, summary),
                "clusterId": "",
            }
        )
    return articles


class NewsCollector:
    def __init__(self, storage: NewsroomStorage, settings: Settings | None = None) -> None:
        self.storage = storage
        self.settings = settings or get_settings()

    def _in_cooldown(self, feed_id: str) -> bool:
        feed_state = self.storage.db["feeds"].get(feed_id, {})
        cooldown_until = feed_state.get("cooldownUntil")
        if not cooldown_until:
            return False
        try:
            dt = datetime.fromisoformat(str(cooldown_until).replace("Z", "+00:00"))
            return dt > datetime.now(timezone.utc)
        except ValueError:
            return False

    def _record_feed_result(
        self, feed_id: str, ok: bool, item_count: int, new_count: int, error: str | None, checked_at: str
    ) -> None:
        state = self.storage.db["feeds"].get(feed_id)
        if not state:
            return
        state["lastCheckedAt"] = checked_at
        state["lastItemCount"] = item_count
        state["lastNewCount"] = new_count
        if ok:
            state["lastStatus"] = "ok"
            state["lastError"] = None
            state["consecutiveErrors"] = 0
            state["cooldownUntil"] = None
            state["totalCollected"] = int(state.get("totalCollected", 0)) + max(0, new_count)
        else:
            errs = int(state.get("consecutiveErrors", 0)) + 1
            state["consecutiveErrors"] = errs
            state["lastError"] = (error or "Feed request failed")[:220]
            if errs >= self.settings.circuit_breaker_threshold:
                state["lastStatus"] = "cooldown"
                until = datetime.now(timezone.utc) + timedelta(
                    seconds=self.settings.circuit_breaker_cooldown_seconds
                )
                state["cooldownUntil"] = until.isoformat().replace("+00:00", "Z")
            else:
                state["lastStatus"] = "error"
        self.storage.persist()

    async def _fetch_one(
        self, client: httpx.AsyncClient, feed: FeedConfig, force: bool
    ) -> tuple[int, int, int, int]:
        if not force and self._in_cooldown(feed.id):
            return 0, 0, 0, 1
        checked_at = utc_now_iso()
        try:
            resp = await client.get(
                feed.url,
                headers={
                    "User-Agent": "Mozilla/5.0 (compatible; POLYMATHISIAN-Newsroom/2.0)",
                    "Accept": "application/rss+xml, application/atom+xml, application/xml, text/xml;q=0.9, */*;q=0.8",
                },
            )
            resp.raise_for_status()
            items = parse_feed_xml(resp.text, feed, checked_at, self.settings.max_items_per_feed)
            new_count, dup_count = self.storage.add_articles(items)
            self._record_feed_result(feed.id, True, len(items), new_count, None, checked_at)
            return new_count, dup_count, 0, 0
        except Exception as exc:  # noqa: BLE001
            self._record_feed_result(feed.id, False, 0, 0, str(exc), checked_at)
            return 0, 0, 1, 0

    async def fetch_all(
        self,
        trigger: Literal["startup", "scheduled", "manual"] = "manual",
        force: bool = False,
    ) -> FetchLogRecord:
        started_at = utc_now_iso()
        t0 = time.monotonic()
        new_total = dup_total = err_total = skip_total = 0

        async with httpx.AsyncClient(timeout=self.settings.request_timeout_seconds, follow_redirects=True) as client:
            results = await asyncio.gather(*(self._fetch_one(client, f, force) for f in FEEDS))

        for new_c, dup_c, err_c, skip_c in results:
            new_total += new_c
            dup_total += dup_c
            err_total += err_c
            skip_total += skip_c

        log = FetchLogRecord(
            id=uuid.uuid4().hex[:8],
            startedAt=started_at,
            completedAt=utc_now_iso(),
            trigger=trigger,
            newCount=new_total,
            duplicateCount=dup_total,
            errorCount=err_total,
            skippedCount=skip_total,
            durationMs=int((time.monotonic() - t0) * 1000),
        )
        self.storage.record_fetch_log(log)
        return log
