"""Repository helpers for articles, sentiment, entities, embeddings, jobs, and model runs."""

from __future__ import annotations

import json
import sqlite3
import struct
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional

from intelligence.database.connection import get_connection


def utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def pack_embedding(vector: List[float]) -> bytes:
    return struct.pack(f"<{len(vector)}f", *vector)


def unpack_embedding(blob: bytes) -> List[float]:
    count = len(blob) // 4
    return list(struct.unpack(f"<{count}f", blob))


class IntelligenceRepository:
    def __init__(self, db_path: Path | None = None) -> None:
        self.db_path = db_path

    def _conn(self) -> sqlite3.Connection:
        return get_connection(self.db_path)

    def save_sentiment(
        self,
        article_id: str,
        label: str,
        confidence: float,
        positive: float,
        negative: float,
        neutral: float,
        model_name: str,
        model_version: str = "1.0",
    ) -> None:
        conn = self._conn()
        try:
            conn.execute(
                """
                INSERT INTO sentiment_results (
                    article_id, label, confidence, positive, negative, neutral,
                    model_name, model_version, analyzed_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(article_id) DO UPDATE SET
                    label = excluded.label,
                    confidence = excluded.confidence,
                    positive = excluded.positive,
                    negative = excluded.negative,
                    neutral = excluded.neutral,
                    model_name = excluded.model_name,
                    model_version = excluded.model_version,
                    analyzed_at = excluded.analyzed_at
                """,
                (
                    article_id,
                    label,
                    confidence,
                    positive,
                    negative,
                    neutral,
                    model_name,
                    model_version,
                    utc_now_iso(),
                ),
            )
            conn.commit()
        finally:
            conn.close()

    def save_article_entities(
        self, article_id: str, entities: List[Dict[str, Any]]
    ) -> None:
        conn = self._conn()
        try:
            conn.execute("DELETE FROM article_entities WHERE article_id = ?", (article_id,))
            conn.executemany(
                """
                INSERT OR REPLACE INTO article_entities (
                    article_id, entity_name, entity_type, ticker, sector, confidence
                ) VALUES (?, ?, ?, ?, ?, ?)
                """,
                [
                    (
                        article_id,
                        e.get("name", ""),
                        e.get("type", "ORG"),
                        e.get("ticker"),
                        e.get("sector"),
                        float(e.get("confidence", 1.0)),
                    )
                    for e in entities
                    if e.get("name")
                ],
            )
            conn.commit()
        finally:
            conn.close()

    def save_embedding(
        self, article_id: str, model_name: str, vector: List[float]
    ) -> None:
        conn = self._conn()
        try:
            conn.execute(
                """
                INSERT INTO embeddings (
                    article_id, model_name, dimensions, vector_blob, vector_json, created_at
                ) VALUES (?, ?, ?, ?, NULL, ?)
                ON CONFLICT(article_id) DO UPDATE SET
                    model_name = excluded.model_name,
                    dimensions = excluded.dimensions,
                    vector_blob = excluded.vector_blob,
                    created_at = excluded.created_at
                """,
                (article_id, model_name, len(vector), pack_embedding(vector), utc_now_iso()),
            )
            conn.commit()
        finally:
            conn.close()

    def mark_article_processed(
        self, article_id: str, category: Optional[str] = None, entities: Optional[List[str]] = None
    ) -> None:
        conn = self._conn()
        try:
            if category and entities is not None:
                conn.execute(
                    "UPDATE articles SET processing_status = 'completed', category = ?, entities_json = ? WHERE id = ?",
                    (category, json.dumps(entities), article_id),
                )
            else:
                conn.execute(
                    "UPDATE articles SET processing_status = 'completed' WHERE id = ?",
                    (article_id,),
                )
            conn.commit()
        finally:
            conn.close()

    def get_job_counts(self) -> Dict[str, int]:
        conn = self._conn()
        try:
            rows = conn.execute(
                "SELECT status, COUNT(*) as cnt FROM processing_jobs GROUP BY status"
            ).fetchall()
            out = {
                "pending": 0,
                "processing": 0,
                "completed": 0,
                "failed": 0,
                "retry_scheduled": 0,
            }
            for r in rows:
                if r["status"] in out:
                    out[r["status"]] = int(r["cnt"])
            return out
        finally:
            conn.close()

    def list_pending_jobs(self, limit: int = 20) -> List[Dict[str, Any]]:
        conn = self._conn()
        try:
            rows = conn.execute(
                """
                SELECT * FROM processing_jobs
                WHERE status IN ('pending', 'retry_scheduled') AND attempts < max_attempts
                ORDER BY created_at ASC LIMIT ?
                """,
                (limit,),
            ).fetchall()
            return [dict(r) for r in rows]
        finally:
            conn.close()

    def update_job_status(
        self, job_id: str, status: str, error_message: Optional[str] = None
    ) -> None:
        conn = self._conn()
        try:
            conn.execute(
                """
                UPDATE processing_jobs
                SET status = ?, error_message = ?,
                    attempts = CASE WHEN ? = 'processing' THEN attempts + 1 ELSE attempts END,
                    updated_at = ?
                WHERE id = ?
                """,
                (status, error_message, status, utc_now_iso(), job_id),
            )
            conn.commit()
        finally:
            conn.close()
