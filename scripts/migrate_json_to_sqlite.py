"""Idempotent migration script: data/newsroom.json -> data/newsroom.db (SQLite + FTS5)."""

from __future__ import annotations

import hashlib
import json
import sqlite3
import sys
from datetime import datetime, timezone
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BASE_DIR))

from intelligence.config import COMPANY_MASTER_FILE, LEGACY_JSON_FILE, SQLITE_DB_FILE
from intelligence.database.connection import get_connection, init_database


def migrate(json_path: Path = LEGACY_JSON_FILE, db_path: Path = SQLITE_DB_FILE) -> None:
    if not json_path.exists():
        print(f"No legacy JSON found at {json_path}")
        return
    init_database(db_path)
    data = json.loads(json_path.read_text(encoding="utf-8"))
    conn = get_connection(db_path)
    try:
        # Seed company master
        if COMPANY_MASTER_FILE.exists():
            for item in json.loads(COMPANY_MASTER_FILE.read_text(encoding="utf-8")):
                eid = hashlib.sha1(item["name"].lower().encode()).hexdigest()[:12]
                conn.execute(
                    """
                    INSERT INTO entities (id, name, entity_type, ticker, exchange, sector, aliases_json, region)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                    ON CONFLICT(name) DO UPDATE SET ticker=excluded.ticker, sector=excluded.sector
                    """,
                    (
                        eid,
                        item["name"],
                        item["type"],
                        item.get("ticker"),
                        item.get("exchange"),
                        item.get("sector"),
                        json.dumps(item.get("aliases", [])),
                        item.get("region", "Global"),
                    ),
                )

        art_added = 0
        for a in data.get("articles", []):
            title = a.get("title", "")
            summary = a.get("summary", "")
            entities = a.get("entities", [])
            cur = conn.execute(
                """
                INSERT OR IGNORE INTO articles (
                    id, title, url, canonical_url, source, feed_id, niche, region, category,
                    authority_score, published_at, fetched_at, summary, cleaned_text,
                    snapshot_hash, entities_json, cluster_id, language, processing_status
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'en', 'completed')
                """,
                (
                    a["id"],
                    title,
                    a["url"],
                    a.get("canonicalUrl", a["url"]),
                    a.get("source", "Unknown"),
                    a.get("feedId", ""),
                    a.get("niche", "Finance"),
                    a.get("region", "Global"),
                    a.get("category", "Markets"),
                    int(a.get("authorityScore", 75)),
                    a.get("publishedAt"),
                    a.get("fetchedAt", datetime.now(timezone.utc).isoformat()),
                    summary,
                    f"{title}. {summary}".strip(),
                    a.get("snapshotHash", ""),
                    json.dumps(entities),
                    a.get("clusterId", ""),
                ),
            )
            if cur.rowcount > 0:
                art_added += 1
                conn.execute(
                    "INSERT INTO articles_fts (id, title, summary, source, entities) VALUES (?, ?, ?, ?, ?)",
                    (a["id"], title, summary, a.get("source", ""), " ".join(entities)),
                )

        stories_added = 0
        for s in data.get("stories", []):
            cur = conn.execute(
                """
                INSERT OR IGNORE INTO stories (
                    id, cluster_id, topic_title, niche, region, category, status,
                    revision_count, max_revisions, newsworthiness_score, custom_angle,
                    source_article_ids_json, source_snapshots_json, research_json,
                    editor_ranking_json, article_json, fact_check_json, seo_json,
                    editor_qa_json, human_notes, scheduled_for, published_at,
                    retracted_reason, events_json, created_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    s["id"],
                    s.get("clusterId"),
                    s.get("topicTitle", ""),
                    s.get("niche", "Finance"),
                    s.get("region", "Global"),
                    s.get("category", "Markets"),
                    s.get("status", "clustered"),
                    int(s.get("revisionCount", 0)),
                    int(s.get("maxRevisions", 2)),
                    int(s.get("newsworthinessScore", 50)),
                    s.get("customAngle", ""),
                    json.dumps(s.get("sourceArticleIds", [])),
                    json.dumps(s.get("sourceSnapshots", [])),
                    json.dumps(s["research"]) if s.get("research") else None,
                    json.dumps(s["editorRanking"]) if s.get("editorRanking") else None,
                    json.dumps(s["article"]) if s.get("article") else None,
                    json.dumps(s["factCheck"]) if s.get("factCheck") else None,
                    json.dumps(s["seo"]) if s.get("seo") else None,
                    json.dumps(s["editorQa"]) if s.get("editorQa") else None,
                    s.get("humanNotes", ""),
                    s.get("scheduledFor"),
                    s.get("publishedAt"),
                    s.get("retractedReason"),
                    json.dumps(s.get("events", [])),
                    s.get("createdAt", datetime.now(timezone.utc).isoformat()),
                    s.get("updatedAt", datetime.now(timezone.utc).isoformat()),
                ),
            )
            if cur.rowcount > 0:
                stories_added += 1
            for ev in s.get("events", []):
                conn.execute(
                    """
                    INSERT OR IGNORE INTO editorial_events (id, story_id, event_type, actor, summary, note, timestamp)
                    VALUES (?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        ev["id"],
                        s["id"],
                        ev.get("type", "status_change"),
                        ev.get("actor", "system"),
                        ev.get("summary", ""),
                        ev.get("note", ""),
                        ev.get("timestamp", datetime.now(timezone.utc).isoformat()),
                    ),
                )

        conn.commit()
        print(f"Migrated +{art_added} articles and +{stories_added} stories into {db_path}")
    finally:
        conn.close()


if __name__ == "__main__":
    migrate()
