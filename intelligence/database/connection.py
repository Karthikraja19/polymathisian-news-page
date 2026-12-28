"""Shared WAL-mode SQLite connection matching Node.js node:sqlite."""

from __future__ import annotations

import sqlite3
from pathlib import Path

from intelligence.config import SCHEMA_FILE, SQLITE_DB_FILE


def get_connection(db_path: Path | None = None) -> sqlite3.Connection:
    target = db_path or SQLITE_DB_FILE
    target.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(str(target), timeout=10.0)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode = WAL;")
    conn.execute("PRAGMA foreign_keys = ON;")
    conn.execute("PRAGMA busy_timeout = 5000;")
    return conn


def init_database(db_path: Path | None = None) -> None:
    conn = get_connection(db_path)
    try:
        if SCHEMA_FILE.exists():
            conn.executescript(SCHEMA_FILE.read_text(encoding="utf-8"))
        conn.commit()
    finally:
        conn.close()
