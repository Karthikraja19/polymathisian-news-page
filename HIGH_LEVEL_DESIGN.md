# High-Level Design (HLD) — POLYMATHISIAN V2

**Official Brand:** POLYMATHISIAN — *One Intelligence. Every Perspective.*  
**Architecture Blueprint:** V2 Local-First Financial Intelligence Newsroom (Zero External LLM API Dependency)  
**Primary Runtime:** React 19 + Vite 8 + Express 4 (`node server.ts`, Node 22+ `node:sqlite`) + Python FastAPI (`intelligence/`) + Ollama `qwen2.5:3b` (`llm/`)

---

## 1. System Overview & Core Principles

POLYMATHISIAN V2 separates news acquisition, NLP intelligence, article generation, verification, and publishing into independent local-first layers:

> **Approved Feeds → Cleaning & Deduplication → Local NLP Intelligence (FinBERT / spaCy / MiniLM) → Financial Intelligence & Clustering → Qwen Drafting (Ollama) → Verification & Originality Audit → Mandatory Human Approval Gate → Public Edition**

### Architectural Separation

- **Python & pretrained models handle intelligence (`intelligence/`):** sentiment, NER, company/regulator mapping, semantic embeddings, clustering, event detection, research briefs, and claim verification.
- **Qwen handles original writing only (`llm/` via Ollama):** evidence-pack-driven drafting and revision returning structured JSON.
- **Node.js handles APIs, RSS, workflow & persistence (`server.ts`, `server/`):** Express REST API, 30-minute RSS scheduler, circuit breakers, `node:sqlite` WAL storage, and deterministic fallbacks when Python or Ollama is offline.
- **Human editors control publication:** every story stops at **Human review** before approval or publication.
- **No paid generative AI API required:** `@google/genai` and `GEMINI_API_KEY` are completely removed from the runtime and `package.json`.

---

## 2. Layered System Architecture

```text
┌────────────────────────────────────────────────────────────────────────────┐
│ Layer 01 — NEWS ACQUISITION (server/rss.ts · server/config.ts)             │
│   11 Approved RSS/Atom Feeds (Fed, ECB, RBI, SEBI, Ars Technica, GNews)    │
│   30-min Scheduler · Parallel Fetch · 20s Timeout · Circuit Breakers       │
└────────────────────────────────────┬───────────────────────────────────────┘
                                     ▼
┌────────────────────────────────────────────────────────────────────────────┐
│ Layer 02 — DATA ENGINEERING & STORAGE (server/clustering.ts · store.ts)    │
│   URL Canonicalization · HTML Stripping · SHA-256 Snapshot Hashing         │
│   Built-in node:sqlite (data/newsroom.db, WAL mode, 15 tables + FTS5)      │
│   One-time lossless migration from data/newsroom.json                      │
└────────────────────────────────────┬───────────────────────────────────────┘
                                     ▼
┌────────────────────────────────────────────────────────────────────────────┐
│ Layer 03 — LOCAL NLP INTELLIGENCE (intelligence/ · FastAPI :8000)          │
│   FinBERT (ProsusAI/finbert, CPU)     → Financial sentiment + confidence   │
│   spaCy (en_core_web_sm) + Dictionary → Companies, regulators, locations   │
│   MiniLM (all-MiniLM-L6-v2, CPU)      → 384-d semantic embeddings          │
│   Hybrid Rules/ML Classifier          → Beat & category tagging            │
└────────────────────────────────────┬───────────────────────────────────────┘
                                     ▼
┌────────────────────────────────────────────────────────────────────────────┐
│ Layer 04 — FINANCIAL INTELLIGENCE ENGINE (intelligence/finance + research) │
│   Event Detection · Company/Sector Mapping · Market Impact Indicators      │
│   Semantic/Entity Clustering · Newsworthiness Ranking · Research Briefs    │
└────────────────────────────────────┬───────────────────────────────────────┘
                                     ▼
┌────────────────────────────────────────────────────────────────────────────┐
│ Layer 05 — LOCAL GENERATIVE ENGINE (llm/ · Ollama :11434 · qwen2.5:3b)     │
│   Evidence-pack-driven drafting & revision · Structured JSON output        │
│   Gated by LOCAL_LLM_ENABLED (true locally, false on Cloud Run/AI Studio)  │
└────────────────────────────────────┬───────────────────────────────────────┘
                                     ▼
┌────────────────────────────────────────────────────────────────────────────┐
│ Layer 06 — EDITORIAL VALIDATION (intelligence/editorial · deterministic.ts)│
│   Claim-to-source matching · 6-word n-gram overlap / originality scan      │
│   Bounded auto-revision loop (max 2) · SEO metadata & QA checks            │
└────────────────────────────────────┬───────────────────────────────────────┘
                                     ▼
┌────────────────────────────────────────────────────────────────────────────┐
│ Layer 07 — HUMAN EDITORIAL DESK (DeskView · QueueView · WireView)          │
│   Multi-select batch pipelines (Run All up to 15 / Combine up to 12)       │
│   Mandatory Gate: Single or Batch Approve / Publish / Revise / Reject      │
│   Post-publish: Correction (updated) / Retract · Idempotent transitions    │
│   Approved/Scheduled/Published/Updated items auto-removed from active Wire │
└────────────────────────────────────┬───────────────────────────────────────┘
                                     ▼
┌────────────────────────────────────────────────────────────────────────────┐
│ Layer 08 — PUBLIC EDITION PORTAL (EditionView)                             │
│   Broadsheet layout · Niche & search filters · Reader View mode            │
│   Sources & Further Reading outbound attribution links                     │
└────────────────────────────────────────────────────────────────────────────┘
```

---

## 3. Execution & Fallback Strategy (`server/local-ai.ts`)

Every pipeline stage attempts the local specialist service first and degrades gracefully without failing the newsroom when run without local Python/GPU services (such as in hosted preview/Cloud Run containers):

| Stage | Primary Local Engine | Fallback (Offline / Cloud Preview) |
| :--- | :--- | :--- |
| Research Brief | FastAPI `POST /api/v1/research/brief` | Deterministic synthesis over stored snapshots |
| Chief Editor Ranking | FastAPI `POST /api/v1/process/article` / `news_ranker.py` | Deterministic authority + corroboration scorer |
| Article Drafting / Revision | Ollama `POST /api/chat` (`qwen2.5:3b`) when `LOCAL_LLM_ENABLED=true` | Deterministic evidence-grounded broadsheet synthesizer |
| Fact-Check & Originality | FastAPI `POST /api/v1/editorial/verify` | Deterministic 6-word n-gram overlap & claim-grounding audit |
| SEO Metadata | Deterministic canonical slug, description & JSON-LD (`server/deterministic.ts`) | Same |
| Final Editor QA | FastAPI `POST /api/v1/editorial/validate` | Deterministic attribution & compliance checklist |

All runs record latency, provider (`local_fastapi`, `local_ollama`, `deterministic`), status, and errors in `model_runs` and surface live health in **Ops** via `GET /api/system/local-status`.

---

## 4. Story Workflow Finite State Machine (FSM)

```text
DISCOVERED / CLUSTERED  (Visible on active Wire)
   │  • Run All Pipelines (N) → separate dossiers (up to 15 items, error-isolated)
   │  • Combine into 1 (N)    → single multi-source dossier (up to 12 sources)
   │  • Open in Desk / Auto-Brief Top Cluster
   ▼
RESEARCHING ──(persisted)──▶ BRIEF_SUBMITTED ──▶ SELECTED
   ▼
DRAFTING (Ollama Qwen / local fallback) ◄──────────────┐
   ▼                                                   │ (flag & rev < 2)
FACT_CHECKING (Claim grounding + 6-word overlap)       │
   ├──(flagged)──▶ REVISION_REQUESTED ─────────────────┘
   ▼
SEO METADATA ──▶ EDITOR_QA
   ▼
HUMAN_REVIEW  ◄─── Mandatory Gate (Never auto-published)
   ├──(Approve / Approve All)───────▶ APPROVED ──(removed from Wire)
   ├──(Publish / Publish All)───────▶ PUBLISHED ──(removed from Wire, live on Edition)
   ├──(Request revision)────────────▶ REVISION_REQUESTED
   └──(Reject)──────────────────────▶ REJECTED

PUBLISHED ──(Post correction)──▶ UPDATED (remains hidden from Wire)
          └──(Retract)─────────▶ RETRACTED
```

### Multi-Select Batch & Duplicate Prevention Guarantees

1. **Per-Item Pipeline Isolation (`src/App.tsx`):** `handleRunSeparatePipelines` deduplicates selected IDs (capped at 15), resolves metadata across loaded `articles`, `clusters`, and SQLite fallback (preventing dropped cluster leads outside the newest 240 rows), wraps each create/run call in its own `try/catch`, and automatically navigates **Queue** to the **Needs Approval** filter.
2. **Batch Queue Operations (`src/components/QueueView.tsx`):** Displays **Approve All (N)** for `human_review` stories and **Publish All Approved (N)** for `approved` stories, using the same idempotent `PATCH /api/stories/:id/transition` endpoint.
3. **Read-Time Wire Exclusion (`server/store.ts`):** Raw ingested articles and clusters are **never deleted** when approved or published (deleting them would allow the next RSS sweep to re-ingest identical URLs). Instead, `store.getCompletedSourceRefs()` collects `cluster_id` and `source_article_ids_json` for all stories in `('approved', 'scheduled', 'published', 'updated')` and filters them out of `GET /api/newsroom` (`Clusters` and `All Items`) and `POST /api/newsroom/discover-briefs`. When a story transitions, `App.tsx` also prunes its source IDs from `selectedIds`.

---

## 5. SQLite Data Model (`intelligence/database/schema.sql`)

Active database: `data/newsroom.db` (Node 22+ built-in `node:sqlite`, WAL mode).

| Table | Purpose |
| :--- | :--- |
| `articles` | Normalized ingested items with canonical URL, publisher, authority score, SHA-256 hash, language & processing status |
| `articles_fts` | FTS5 virtual full-text search index over article headlines, summaries, and entities |
| `clusters` | Deduplicated story events, lead article, publisher list, entities, newsworthiness score, and `briefed_story_id` |
| `entities` | Seeded company/regulator/exchange dictionary (`data/company_master.json`, 39 entries) |
| `article_entities` | Many-to-many link between articles and recognized financial entities |
| `sentiment_results` | FinBERT positive/negative/neutral probabilities and sentiment label |
| `embeddings` | 384-d MiniLM embedding vectors for semantic clustering & search |
| `research_briefs` | Structured evidence-based research briefs linked to stories/clusters |
| `stories` | Complete dossier state, FSM status, revision count, source snapshots, article draft, SEO & QA JSON |
| `fact_checks` | Claim-to-source verification records and originality audit findings |
| `editorial_events` | Immutable audit trail of agent and human workflow transitions |
| `feeds` | Feed definitions, health metrics, consecutive error counts, and circuit-breaker cooldown timestamps |
| `fetch_logs` | History of startup, scheduled, and manual RSS collection sweeps |
| `processing_jobs` | Local background job queue tracking pending/processing/completed/failed/retry states |
| `model_runs` | Telemetry for every FastAPI, Ollama, and deterministic execution (latency, provider, errors) |
| `metadata` | Key-value runtime metadata (e.g., last fetch timestamp, migration markers) |

---

## 6. Service Endpoints

### Node.js / Express (`server.ts`, Port `3000`)

- `GET /api/public/articles` — published/updated edition feed
- `GET /api/newsroom` — active Wire articles & clusters (`excludeCompleted: true`), feeds, logs, stats, agents, monitoring
- `POST /api/feeds/fetch` — trigger RSS sweep (`force`)
- `GET /api/system/local-status` — probe SQLite, FastAPI `:8000`, Ollama `:11434`, and `processing_jobs`
- `POST /api/newsroom/discover-briefs` — auto-brief top un-published clusters
- `GET /api/stories`, `POST /api/stories` (up to 12 `articleIds`), `DELETE /api/stories/:id`
- `POST /api/stories/:id/agents/:agent` — run individual stage or full `pipeline`
- `PATCH /api/stories/:id/transition` — idempotent FSM status update

### Python FastAPI (`intelligence/api/routes.py`, Port `8000`, Prefix `/api/v1`)

- `GET /health`, `GET /models/status`
- `POST /sentiment`, `POST /entities`, `POST /embeddings`, `POST /classify`
- `POST /process/article`, `POST /cluster`, `POST /research/brief`
- `POST /editorial/verify`, `POST /editorial/validate`

---

## 7. Environment Isolation & Deployment Profiles

| Variable | AI Studio / Cloud Run (`.env.example`) | Local Windows 11 (`.env.local-win.example`) |
| :--- | :--- | :--- |
| `NEWSROOM_SQLITE_FILE` | `./data/newsroom.db` | `./data/newsroom.db` |
| `INTELLIGENCE_API_URL` | `http://127.0.0.1:8000` | `http://127.0.0.1:8000` |
| `INTELLIGENCE_TIMEOUT_SECONDS` | `15` | `15` |
| `FINBERT_DEVICE` | `cpu` | `cpu` |
| `EMBEDDING_DEVICE` | `cpu` | `cpu` |
| `LOCAL_LLM_ENABLED` | `false` | `true` |
| `OLLAMA_BASE_URL` | `http://127.0.0.1:11434` | `http://127.0.0.1:11434` |
| `LOCAL_LLM_MODEL` | `qwen2.5:3b` | `qwen2.5:3b` |
| `LOCAL_LLM_TIMEOUT_SECONDS` | `90` | `90` |

When `LOCAL_LLM_ENABLED` is omitted, `server/config.ts` resolves `false` on hosted cloud containers (`NODE_ENV=production` or `K_SERVICE` present) and `true` in local environments. All numeric environment variables are parsed safely via `parseEnvNumber` to avoid `NaN` failures.

---

## 8. Security, UI Ergonomics & Reliability

- **No Secrets in Client:** All configuration is server-side only; zero external LLM API keys exist in client code or `package.json`.
- **Idempotent Transitions & Atomic SQLite Writes:** WAL journaling protects concurrent reads/writes; repeat approve/publish calls without note changes are no-ops.
- **Per-Feed Circuit Breakers:** Unhealthy feeds enter a 45-minute cooldown after 3 failures without blocking other feeds.
- **Reader/Ops Separation:** Internal hashes, job queues, and model health live strictly in **Desk** and **Ops**; **Edition** shows clean attributed reporting.
- **Header Layout Polish:** Sticky navigation bar (`src/components/Header.tsx`) stretches to full header height with the active underline inside bounds and scrollbars hidden to prevent vertical scroll arrows on Windows browsers.

---

## 9. Next Scaling Steps

1. **Controlled Full-Text Extraction:** Add licensed article-body fetching for approved feeds beyond RSS snippets.
2. **Authentication & RBAC:** Separate `public_reader`, `editor`, `managing_editor`, and `admin` roles before multi-user deployment.
3. **PostgreSQL + `pgvector` Migration:** Scale SQLite to Postgres + `pgvector` when moving beyond single-node local/SMB workloads.
4. **Expanded Coverage & Alerts:** Add additional regulatory feeds, sector dashboards, sentiment time-series charts, and scheduled digest exports.
