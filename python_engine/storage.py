"""Atomic JSON store sharing POLYMATHISIAN's data/newsroom.json format."""

from __future__ import annotations

import json
import os
import tempfile
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional

from .config import FEEDS, MODEL_PRICING_PER_1M, Settings, get_settings
from .schemas import AgentLogRecord, AiMonitoringMetrics, ExecutionProvider, FetchLogRecord


def utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")


def estimate_cost_usd(model: str, input_tokens: int, output_tokens: int) -> float:
    rates = MODEL_PRICING_PER_1M.get(model, {"input": 0.0, "output": 0.0})
    return round(
        (input_tokens / 1_000_000) * rates["input"] + (output_tokens / 1_000_000) * rates["output"],
        6,
    )


def _default_feeds() -> Dict[str, Dict[str, Any]]:
    return {
        f.id: {
            "id": f.id,
            "name": f.name,
            "url": f.url,
            "niche": f.niche,
            "region": f.region,
            "authorityScore": f.authority_score,
            "description": f.description,
            "lastCheckedAt": None,
            "lastStatus": "pending",
            "lastItemCount": 0,
            "lastNewCount": 0,
            "lastError": None,
            "consecutiveErrors": 0,
            "cooldownUntil": None,
            "totalCollected": 0,
        }
        for f in FEEDS
    }


class NewsroomStorage:
    """Atomic file-backed store preserving existing articles, stories, and logs."""

    def __init__(self, settings: Optional[Settings] = None) -> None:
        self.settings = settings or get_settings()
        self.db_file: Path = self.settings.db_file
        self.db: Dict[str, Any] = {
            "articles": [],
            "clusters": [],
            "feeds": _default_feeds(),
            "logs": [],
            "stories": [],
            "agentLogs": [],
            "aiCache": {},
            "checkpoints": {},
            "lastFetchAt": None,
        }
        self.load()

    def load(self) -> None:
        self.db_file.parent.mkdir(parents=True, exist_ok=True)
        if not self.db_file.exists():
            return
        raw = json.loads(self.db_file.read_text(encoding="utf-8"))
        defaults = _default_feeds()
        existing_feeds = raw.get("feeds", {}) if isinstance(raw.get("feeds"), dict) else {}
        for feed_id, default_val in defaults.items():
            if feed_id in existing_feeds and isinstance(existing_feeds[feed_id], dict):
                merged = {**default_val, **existing_feeds[feed_id]}
                defaults[feed_id] = merged

        self.db = {
            "articles": list(raw.get("articles", [])),
            "clusters": list(raw.get("clusters", [])),
            "feeds": defaults,
            "logs": list(raw.get("logs", [])),
            "stories": list(raw.get("stories", [])),
            "agentLogs": list(raw.get("agentLogs", [])),
            "aiCache": dict(raw.get("aiCache", {})) if isinstance(raw.get("aiCache"), dict) else {},
            "checkpoints": dict(raw.get("checkpoints", {})) if isinstance(raw.get("checkpoints"), dict) else {},
            "lastFetchAt": raw.get("lastFetchAt"),
        }

    def persist(self) -> None:
        self.db_file.parent.mkdir(parents=True, exist_ok=True)
        fd, tmp_path = tempfile.mkstemp(prefix=".newsroom.", suffix=".tmp", dir=str(self.db_file.parent))
        try:
            with os.fdopen(fd, "w", encoding="utf-8") as handle:
                json.dump(self.db, handle, indent=2, ensure_ascii=False)
            os.replace(tmp_path, self.db_file)
        except Exception:
            if os.path.exists(tmp_path):
                os.unlink(tmp_path)
            raise

    def add_articles(self, candidates: List[Dict[str, Any]]) -> tuple[int, int]:
        existing_ids = {a.get("id") for a in self.db["articles"]}
        existing_urls = {a.get("canonicalUrl") for a in self.db["articles"]}
        new_count = 0
        dup_count = 0

        for item in candidates:
            if item.get("id") in existing_ids or item.get("canonicalUrl") in existing_urls:
                dup_count += 1
            else:
                existing_ids.add(item.get("id"))
                existing_urls.add(item.get("canonicalUrl"))
                self.db["articles"].append(item)
                new_count += 1

        if new_count > 0:
            self.db["articles"].sort(
                key=lambda a: str(a.get("publishedAt") or a.get("fetchedAt") or ""),
                reverse=True,
            )
            self.db["articles"] = self.db["articles"][: self.settings.max_stored_articles]
            self.persist()
        return new_count, dup_count

    def save_clusters(self, clusters: List[Dict[str, Any]]) -> None:
        self.db["clusters"] = clusters
        self.persist()

    def save_story(self, story: Dict[str, Any]) -> Dict[str, Any]:
        stories = self.db["stories"]
        for i, current in enumerate(stories):
            if current.get("id") == story.get("id"):
                stories[i] = story
                break
        else:
            stories.insert(0, story)
        self.persist()
        return story

    def get_story(self, story_id: str) -> Optional[Dict[str, Any]]:
        for s in self.db["stories"]:
            if s.get("id") == story_id:
                return s
        return None

    def record_fetch_log(self, log: FetchLogRecord) -> None:
        self.db["logs"].insert(0, log.model_dump())
        self.db["logs"] = self.db["logs"][: self.settings.max_fetch_logs]
        self.db["lastFetchAt"] = log.completedAt
        self.persist()

    def record_agent_log(self, log: AgentLogRecord) -> None:
        self.db["agentLogs"].insert(0, log.model_dump())
        self.db["agentLogs"] = self.db["agentLogs"][: self.settings.max_agent_logs]
        self.persist()

    def get_cache(self, key: str) -> Optional[Dict[str, Any]]:
        entry = self.db["aiCache"].get(key)
        if not entry:
            return None
        created = entry.get("createdAt")
        if not created:
            return None
        try:
            ts = datetime.fromisoformat(str(created).replace("Z", "+00:00"))
        except ValueError:
            return None
        age_hours = (datetime.now(timezone.utc) - ts).total_seconds() / 3600
        if age_hours > self.settings.gemini_cache_ttl_hours:
            self.db["aiCache"].pop(key, None)
            return None
        return entry

    def set_cache(self, key: str, value: Any, model: str, input_tokens: int, output_tokens: int) -> None:
        cache = self.db["aiCache"]
        cache[key] = {
            "value": value,
            "model": model,
            "inputTokens": input_tokens,
            "outputTokens": output_tokens,
            "createdAt": utc_now_iso(),
        }
        if len(cache) > self.settings.max_ai_cache_entries:
            ordered = sorted(cache.items(), key=lambda kv: str(kv[1].get("createdAt", "")))
            for old_key, _ in ordered[: len(cache) - self.settings.max_ai_cache_entries]:
                cache.pop(old_key, None)
        self.persist()

    def set_checkpoint(self, job_id: str, stage: str, payload: Dict[str, Any]) -> None:
        self.db["checkpoints"][job_id] = {
            "stage": stage,
            "updatedAt": utc_now_iso(),
            "payload": payload,
        }
        self.persist()

    def get_checkpoint(self, job_id: str) -> Optional[Dict[str, Any]]:
        return self.db["checkpoints"].get(job_id)

    def clear_checkpoint(self, job_id: str) -> None:
        if job_id in self.db["checkpoints"]:
            self.db["checkpoints"].pop(job_id, None)
            self.persist()

    def get_ai_monitoring(self) -> AiMonitoringMetrics:
        today = utc_now_iso()[:10]
        gem_reqs = 0
        gem_cost = 0.0
        local_reqs = 0
        det_reqs = 0
        cache_hits = 0
        fallbacks = 0
        in_tok = 0
        out_tok = 0
        total_cost = 0.0
        ok_count = 0
        err_count = 0
        latency: Dict[str, Dict[str, Any]] = {}

        for log in self.db["agentLogs"]:
            provider: ExecutionProvider = log.get("provider") or (
                "deterministic" if log.get("model") == "deterministic" else "gemini"
            )
            is_today = str(log.get("executedAt", ""))[:10] == today
            if log.get("status") == "ok":
                ok_count += 1
            else:
                err_count += 1

            in_tok += int(log.get("inputTokens") or 0)
            out_tok += int(log.get("outputTokens") or 0)
            cost = float(log.get("estimatedCostUsd") or 0.0)
            total_cost += cost

            if is_today:
                if log.get("cacheHit"):
                    cache_hits += 1
                if log.get("fallbackUsed"):
                    fallbacks += 1
                if provider == "gemini" and not log.get("cacheHit"):
                    gem_reqs += 1
                    gem_cost += cost
                elif provider in {"local_ollama", "local_transformers"}:
                    local_reqs += 1
                else:
                    det_reqs += 1

            k = f"{provider}:{log.get('model', 'unknown')}"
            bucket = latency.setdefault(
                k,
                {"model": log.get("model", "unknown"), "provider": provider, "runs": 0, "totalMs": 0, "errorCount": 0},
            )
            bucket["runs"] += 1
            bucket["totalMs"] += int(log.get("durationMs") or 0)
            if log.get("status") != "ok":
                bucket["errorCount"] += 1

        total_today = gem_reqs + local_reqs + det_reqs
        local_pct = round(((local_reqs + det_reqs) / total_today) * 100) if total_today else 0
        exhausted = (
            (self.settings.gemini_max_requests_per_day > 0 and gem_reqs >= self.settings.gemini_max_requests_per_day)
            or (self.settings.gemini_daily_budget_usd > 0 and gem_cost >= self.settings.gemini_daily_budget_usd)
        )

        avg_latency = [
            {
                "model": b["model"],
                "provider": b["provider"],
                "runs": b["runs"],
                "avgDurationMs": round(b["totalMs"] / b["runs"]) if b["runs"] else 0,
                "errorCount": b["errorCount"],
            }
            for b in sorted(latency.values(), key=lambda x: x["runs"], reverse=True)
        ]

        return AiMonitoringMetrics(
            dailyBudgetUsd=self.settings.gemini_daily_budget_usd,
            dailyRequestCap=self.settings.gemini_max_requests_per_day,
            geminiRequestsToday=gem_reqs,
            geminiCostTodayUsd=round(gem_cost, 6),
            localRequestsToday=local_reqs,
            deterministicRequestsToday=det_reqs,
            cacheHitsToday=cache_hits,
            fallbackCountToday=fallbacks,
            totalInputTokens=in_tok,
            totalOutputTokens=out_tok,
            estimatedTotalCostUsd=round(total_cost, 6),
            successCount=ok_count,
            errorCount=err_count,
            localVsCloudPercent=local_pct,
            budgetExhausted=exhausted,
            avgLatencyByModel=avg_latency,
        )
