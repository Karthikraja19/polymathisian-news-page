-- POLYMATHISIAN V2 — Shared SQLite Schema (WAL mode, FTS5 enabled)
-- Accessed by both Node.js (node:sqlite DatabaseSync) and Python (sqlite3).

PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;
PRAGMA busy_timeout = 5000;

CREATE TABLE IF NOT EXISTS articles (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  url TEXT NOT NULL,
  canonical_url TEXT NOT NULL UNIQUE,
  source TEXT NOT NULL,
  feed_id TEXT NOT NULL,
  niche TEXT NOT NULL,
  region TEXT NOT NULL,
  category TEXT NOT NULL,
  authority_score INTEGER NOT NULL DEFAULT 75,
  published_at TEXT,
  fetched_at TEXT NOT NULL,
  summary TEXT NOT NULL DEFAULT '',
  cleaned_text TEXT NOT NULL DEFAULT '',
  snapshot_hash TEXT NOT NULL,
  entities_json TEXT NOT NULL DEFAULT '[]',
  cluster_id TEXT NOT NULL DEFAULT '',
  language TEXT NOT NULL DEFAULT 'en',
  processing_status TEXT NOT NULL DEFAULT 'completed'
);

CREATE INDEX IF NOT EXISTS idx_articles_niche_region ON articles(niche, region);
CREATE INDEX IF NOT EXISTS idx_articles_category ON articles(category);
CREATE INDEX IF NOT EXISTS idx_articles_cluster ON articles(cluster_id);
CREATE INDEX IF NOT EXISTS idx_articles_published ON articles(published_at DESC, fetched_at DESC);

CREATE VIRTUAL TABLE IF NOT EXISTS articles_fts USING fts5(
  id UNINDEXED,
  title,
  summary,
  source,
  entities,
  content=''
);

CREATE TABLE IF NOT EXISTS clusters (
  id TEXT PRIMARY KEY,
  lead_title TEXT NOT NULL,
  lead_article_id TEXT NOT NULL,
  niche TEXT NOT NULL,
  region TEXT NOT NULL,
  category TEXT NOT NULL,
  article_ids_json TEXT NOT NULL DEFAULT '[]',
  source_count INTEGER NOT NULL DEFAULT 1,
  unique_publishers_json TEXT NOT NULL DEFAULT '[]',
  entities_json TEXT NOT NULL DEFAULT '[]',
  latest_at TEXT NOT NULL,
  newsworthiness_score INTEGER NOT NULL DEFAULT 50,
  briefed_story_id TEXT,
  event_type TEXT NOT NULL DEFAULT 'General',
  impact_json TEXT
);

CREATE TABLE IF NOT EXISTS entities (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  entity_type TEXT NOT NULL,
  ticker TEXT,
  exchange TEXT,
  sector TEXT,
  aliases_json TEXT NOT NULL DEFAULT '[]',
  region TEXT NOT NULL DEFAULT 'Global'
);

CREATE TABLE IF NOT EXISTS article_entities (
  article_id TEXT NOT NULL,
  entity_name TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  ticker TEXT,
  sector TEXT,
  confidence REAL NOT NULL DEFAULT 1.0,
  PRIMARY KEY (article_id, entity_name)
);

CREATE TABLE IF NOT EXISTS sentiment_results (
  article_id TEXT PRIMARY KEY,
  label TEXT NOT NULL,
  confidence REAL NOT NULL,
  positive REAL NOT NULL DEFAULT 0,
  negative REAL NOT NULL DEFAULT 0,
  neutral REAL NOT NULL DEFAULT 0,
  model_name TEXT NOT NULL,
  model_version TEXT NOT NULL DEFAULT '1.0',
  analyzed_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS embeddings (
  article_id TEXT PRIMARY KEY,
  model_name TEXT NOT NULL,
  dimensions INTEGER NOT NULL,
  vector_blob BLOB,
  vector_json TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS research_briefs (
  story_id TEXT PRIMARY KEY,
  cluster_id TEXT,
  event_type TEXT NOT NULL DEFAULT 'General',
  brief_json TEXT NOT NULL,
  impact_json TEXT,
  model_version TEXT NOT NULL DEFAULT 'local-v2',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS stories (
  id TEXT PRIMARY KEY,
  cluster_id TEXT,
  topic_title TEXT NOT NULL,
  niche TEXT NOT NULL,
  region TEXT NOT NULL,
  category TEXT NOT NULL,
  status TEXT NOT NULL,
  revision_count INTEGER NOT NULL DEFAULT 0,
  max_revisions INTEGER NOT NULL DEFAULT 2,
  newsworthiness_score INTEGER NOT NULL DEFAULT 50,
  custom_angle TEXT NOT NULL DEFAULT '',
  source_article_ids_json TEXT NOT NULL DEFAULT '[]',
  source_snapshots_json TEXT NOT NULL DEFAULT '[]',
  research_json TEXT,
  editor_ranking_json TEXT,
  article_json TEXT,
  fact_check_json TEXT,
  seo_json TEXT,
  editor_qa_json TEXT,
  human_notes TEXT NOT NULL DEFAULT '',
  scheduled_for TEXT,
  published_at TEXT,
  retracted_reason TEXT,
  events_json TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_stories_status ON stories(status);
CREATE INDEX IF NOT EXISTS idx_stories_updated ON stories(updated_at DESC);

CREATE TABLE IF NOT EXISTS fact_checks (
  id TEXT PRIMARY KEY,
  story_id TEXT NOT NULL,
  overall_assessment TEXT NOT NULL,
  supported_count INTEGER NOT NULL DEFAULT 0,
  unverified_count INTEGER NOT NULL DEFAULT 0,
  overlap_warnings_json TEXT NOT NULL DEFAULT '[]',
  result_json TEXT NOT NULL,
  model_version TEXT NOT NULL DEFAULT 'local-v2',
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS editorial_events (
  id TEXT PRIMARY KEY,
  story_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  actor TEXT NOT NULL,
  summary TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  timestamp TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_editorial_events_story ON editorial_events(story_id);

CREATE TABLE IF NOT EXISTS feeds (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  url TEXT NOT NULL,
  niche TEXT NOT NULL,
  region TEXT NOT NULL,
  authority_score INTEGER NOT NULL,
  description TEXT NOT NULL,
  last_checked_at TEXT,
  last_status TEXT NOT NULL DEFAULT 'pending',
  last_item_count INTEGER NOT NULL DEFAULT 0,
  last_new_count INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  consecutive_errors INTEGER NOT NULL DEFAULT 0,
  cooldown_until TEXT,
  total_collected INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS fetch_logs (
  id TEXT PRIMARY KEY,
  started_at TEXT NOT NULL,
  completed_at TEXT NOT NULL,
  trigger_type TEXT NOT NULL,
  new_count INTEGER NOT NULL DEFAULT 0,
  duplicate_count INTEGER NOT NULL DEFAULT 0,
  error_count INTEGER NOT NULL DEFAULT 0,
  skipped_count INTEGER NOT NULL DEFAULT 0,
  duration_ms INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS processing_jobs (
  id TEXT PRIMARY KEY,
  job_type TEXT NOT NULL,
  target_id TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  attempts INTEGER NOT NULL DEFAULT 0,
  max_attempts INTEGER NOT NULL DEFAULT 3,
  payload_json TEXT NOT NULL DEFAULT '{}',
  error_message TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_jobs_status ON processing_jobs(status, created_at);

CREATE TABLE IF NOT EXISTS model_runs (
  id TEXT PRIMARY KEY,
  agent_id TEXT NOT NULL,
  agent_name TEXT NOT NULL,
  story_id TEXT NOT NULL,
  model TEXT NOT NULL,
  provider TEXT NOT NULL DEFAULT 'deterministic',
  prompt_version TEXT NOT NULL,
  duration_ms INTEGER NOT NULL DEFAULT 0,
  input_tokens INTEGER NOT NULL DEFAULT 0,
  output_tokens INTEGER NOT NULL DEFAULT 0,
  estimated_cost_usd REAL NOT NULL DEFAULT 0,
  cache_hit INTEGER NOT NULL DEFAULT 0,
  fallback_used INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  error_message TEXT,
  executed_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_model_runs_executed ON model_runs(executed_at DESC);

CREATE TABLE IF NOT EXISTS metadata (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
