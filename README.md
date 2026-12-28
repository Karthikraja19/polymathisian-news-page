# POLYMATHISIAN

*One Intelligence. Every Perspective.*

**POLYMATHISIAN V2** is a **local-first financial intelligence newsroom and editorial publishing platform** covering **Finance**, **Technology**, and **Business** across **Global** and **India** beats. It runs with **zero external Gemini/GPT API dependency** — combining Node.js (`node:sqlite` + Express + RSS scheduler), a local Python NLP intelligence service (FinBERT + spaCy + MiniLM + hybrid classifier), local Ollama (`qwen2.5:3b`) for original article drafting, deterministic verification/anti-plagiarism fallbacks, and a mandatory human approval gate before anything reaches the public **Edition**.

---

## Architecture Principles

- **Python & pretrained models handle intelligence** (`intelligence/`): sentiment, NER + company master mapping, embeddings, clustering, event detection, evidence briefs, and claim verification.
- **Qwen handles original article writing only** (`llm/` via Ollama): evidence-pack-driven drafting and revision with structured JSON output.
- **Node.js handles APIs, RSS, persistence & workflow** (`server.ts`, `server/`): Express REST API, 30-minute RSS collector with circuit breakers, built-in `node:sqlite` WAL database (`data/newsroom.db`), and deterministic fallbacks when local AI services are offline.
- **Human editors control publication**: mandatory **Human review** gate with single and batch approve/publish controls.
- **Zero paid generative AI API keys required**.

---

## Key Features

- **Automated Multi-Niche Ingestion:** Collects 11 approved RSS/Atom feeds (Federal Reserve, ECB, RBI, SEBI, Ars Technica, and Google News feeds for Global Finance, India Markets, AI & Cloud, India Tech, and Global/India Corporate) every 30 minutes with per-feed timeouts and circuit breakers (3 consecutive errors → 45-minute cooldown).
- **Two-Stage Deduplication & Story Clustering:** Canonical URL normalization + SHA-256 snapshot hashing eliminates exact duplicates; lexical/entity clustering groups overlapping headlines into ranked story clusters.
- **SQLite + FTS5 Persistence (`data/newsroom.db`):** Uses Node 22+ built-in `node:sqlite` (`DatabaseSync`, WAL mode) across 15 relational tables plus an `articles_fts` full-text index. Automatically performs a one-time lossless migration from legacy `data/newsroom.json` and seeds `data/company_master.json`.
- **6-Stage Pipeline with Auto-Revision Loop:** Runs `Research → Rank → Draft → Verify → SEO → Editor QA`, persisting state after every stage and automatically looping back for up to **2 rewrites** when fact-checking or n-gram overlap checks flag issues.
- **Multi-Select Batch Pipelines:** Select multiple items on the **Wire** tab:
  - **`Run All Pipelines (N)`** *(primary)* — creates separate story dossiers for up to **15** selected items, isolates per-item errors so one failure does not stop the batch, and auto-switches **Queue** to **Needs Approval**.
  - **`Combine into 1 (N)`** *(secondary)* — synthesizes up to **12** selected sources into one multi-source dossier.
  - Resolves IDs across loaded articles, clusters, and SQLite so cluster leads outside the newest 240 rows are never dropped.
- **Duplicate Prevention After Approval / Publishing:** Once a story is **approved**, **scheduled**, **published**, or **updated**, its source articles and associated cluster are automatically filtered out of the active **Wire** (`Clusters` and `All Items`) and **Auto-Brief** candidates while remaining intact in SQLite so future RSS sweeps do not re-import duplicates.
- **Batch Approval & Publishing Gate:** Stories stop at **Human review**. Editors can approve/publish individually from **Desk** or **Queue**, or use **Approve All (N)** and **Publish All Approved (N)** in **Queue** with idempotent backend transitions.
- **Public Edition & Reader View:** Clean broadsheet portal displaying only human-approved and published stories with **Sources & Further Reading** attribution links, **Preview as Reader**, and **View as Reader** mode.
- **Ops & Local AI Health Dashboard:** Live status panel (`GET /api/system/local-status`) showing SQLite health, FastAPI NLP service reachability, Ollama/Qwen model state, processing job queue counts, feed circuit breakers, and execution logs.

---

## Project Structure

```text
.
├── server.ts                          # Express server, REST API, 30-min scheduler, Vite middleware
├── server/
│   ├── config.ts                      # 11 RSS feeds, 7-agent registry, env parsers & runtime defaults
│   ├── clustering.ts                  # URL canonicalization, SHA-256 hashing & story clustering
│   ├── rss.ts                         # Parallel RSS/Atom fetcher with HTML sanitization & circuit breakers
│   ├── store.ts                       # Built-in node:sqlite (WAL) store, FTS5 sync & migration
│   ├── local-ai.ts                    # FastAPI (:8000) + Ollama (:11434) client & local fallbacks
│   ├── deterministic.ts               # Deterministic ranking, n-gram overlap & SEO generation
│   └── deterministic.test.ts          # Node built-in unit tests
├── intelligence/                      # V2 Python FastAPI Local NLP Intelligence Service (:8000)
│   ├── main.py                        # FastAPI app entrypoint with CORS & DB init
│   ├── config.py                      # Device/timeout/model configuration
│   ├── requirements.txt               # Python NLP dependencies (no Gemini/GPT SDK)
│   ├── api/routes.py                  # Versioned /api/v1/* endpoints
│   ├── database/
│   │   ├── schema.sql                 # 15 SQLite tables + articles_fts FTS5 index
│   │   ├── connection.py              # SQLite connection & schema initializer
│   │   └── repository.py              # Article/cluster/entity/brief persistence
│   ├── models/
│   │   ├── model_manager.py           # Lazy model loading & health reporting
│   │   ├── finbert.py                 # ProsusAI/finbert sentiment inference (CPU)
│   │   ├── spacy_ner.py               # spaCy en_core_web_sm + financial dictionary NER
│   │   └── embeddings.py              # all-MiniLM-L6-v2 semantic embeddings (CPU)
│   ├── finance/
│   │   ├── company_master.py          # NSE/global company & regulator dictionary matcher
│   │   ├── sector_mapper.py           # Sector mapping
│   │   ├── impact_analyzer.py         # Market impact scoring
│   │   └── news_ranker.py             # Newsworthiness scoring
│   ├── processing/
│   │   ├── cleaner.py                 # Boilerplate stripping & text normalization
│   │   ├── classifier.py              # Hybrid category classifier
│   │   ├── event_detector.py          # Financial event classification
│   │   └── clustering.py              # Semantic/entity clustering
│   ├── research/research_brief.py     # Evidence-based research brief builder
│   └── editorial/
│       ├── originality.py             # Verbatim overlap checks
│       ├── claim_verifier.py          # Claim-to-source verification
│       └── quality_check.py           # Editorial compliance checks
├── llm/                               # Local Ollama Generative Layer (Qwen 2.5 3B)
│   ├── ollama_client.py               # Structured JSON client for Ollama /api/chat
│   └── prompts/
│       ├── financial_article.txt      # Original article drafting prompt
│       └── article_revision.txt       # Revision prompt for flagged claims/overlap
├── scripts/
│   ├── setup_windows.ps1              # Windows 11 Miniconda + spaCy + Ollama setup script
│   ├── start_local.ps1                # Launches FastAPI (:8000) + Node/React (:3000)
│   ├── migrate_json_to_sqlite.py      # Idempotent JSON → SQLite migration script
│   └── download_models.py             # Pre-download FinBERT & MiniLM weights locally
├── data/
│   ├── company_master.json            # 39 seeded NSE/global companies, exchanges & regulators
│   ├── newsroom.db                    # Active SQLite database (auto-created at runtime)
│   └── newsroom.json                  # Legacy JSON store (auto-migrated into SQLite)
├── src/
│   ├── App.tsx                        # App shell, polling, batch pipeline & bulk transitions
│   ├── index.css                      # Tailwind CSS v4 theme tokens
│   ├── lib/
│   │   ├── api.ts                     # Typed REST client
│   │   ├── format.ts                  # Date/status helpers, Markdown export & JSON-LD builder
│   │   └── types.ts                   # Shared TypeScript interfaces
│   └── components/
│       ├── Header.tsx                 # Full-height 3-zone top bar (Brand · Tabs · Fetch News)
│       ├── EditionView.tsx            # Public broadsheet edition & Reader View
│       ├── WireView.tsx               # Ranked clusters & snapshots with multi-select pipeline bar
│       ├── DeskView.tsx               # 6-stage workbench, Reader Preview & approval controls
│       ├── QueueView.tsx              # Approval list with batch Approve All / Publish All
│       └── OpsView.tsx                # Local AI health, job queue, feed health & execution logs
├── .env.example                       # AI Studio / Cloud Run environment defaults
├── .env.local-win.example             # Local Windows 11 environment defaults
├── python_engine/                     # Earlier hybrid prototype retained for reference
├── README.md                          # Project overview & setup guide
└── HIGH_LEVEL_DESIGN.md               # V2 architecture & technical design document
```

---

## Getting Started

### Prerequisites

- **Node.js 22+** (required for built-in `node:sqlite` `DatabaseSync` and `node server.ts`).
- **Optional for full local ML inference:** Python 3.11 (Miniconda) and [Ollama](https://ollama.com/) with `qwen2.5:3b`. Without them, the Node.js server automatically falls back to deterministic local processing so the full newsroom workflow still runs end-to-end.

### Environment Variables

No paid LLM API keys are needed. Copy the template matching your environment:

| Variable | AI Studio / Cloud Run (`.env.example`) | Local Windows 11 (`.env.local-win.example`) | Description |
| :--- | :--- | :--- | :--- |
| `NEWSROOM_SQLITE_FILE` | `./data/newsroom.db` | `./data/newsroom.db` | Path to the SQLite database file |
| `INTELLIGENCE_API_URL` | `http://127.0.0.1:8000` | `http://127.0.0.1:8000` | Local FastAPI NLP service URL |
| `INTELLIGENCE_TIMEOUT_SECONDS` | `15` | `15` | Request timeout for FastAPI NLP calls |
| `FINBERT_DEVICE` | `cpu` | `cpu` | Inference device for `ProsusAI/finbert` |
| `EMBEDDING_DEVICE` | `cpu` | `cpu` | Inference device for `all-MiniLM-L6-v2` |
| `LOCAL_LLM_ENABLED` | `false` | `true` | Enable Ollama (`qwen2.5:3b`) article generation |
| `OLLAMA_BASE_URL` | `http://127.0.0.1:11434` | `http://127.0.0.1:11434` | Local Ollama server URL |
| `LOCAL_LLM_MODEL` | `qwen2.5:3b` | `qwen2.5:3b` | Ollama model tag used for drafting/revisions |
| `LOCAL_LLM_TIMEOUT_SECONDS` | `90` | `90` | Request timeout for Ollama chat calls |

> **Runtime default:** When `LOCAL_LLM_ENABLED` is unset, `server/config.ts` defaults to `false` on hosted cloud runtimes (`NODE_ENV=production` or `K_SERVICE` set) and `true` locally.

### Node.js Scripts

```bash
# Install dependencies
npm install

# Run full-stack dev server (Express + Vite middleware on port 3000)
npm run dev

# Type-check codebase
npm run lint

# Build production frontend bundle
npm run build

# Start production server (Node 22+ runs server.ts directly)
npm start

# Run deterministic unit tests
node --test server/deterministic.test.ts
```

### Local Windows 11 Setup (Miniconda + Ollama)

```powershell
# 1. Configure local environment
Copy-Item .env.local-win.example .env -Force

# 2. One-time setup: conda env, NLP packages, spaCy model, Qwen 2.5 3B, SQLite migration
.\scripts\setup_windows.ps1

# 3. Optional: pre-download FinBERT and MiniLM weights
conda activate polymathisian
python scripts\download_models.py

# 4. Launch FastAPI (:8000) + Node.js/React (:3000)
.\scripts\start_local.ps1
```

---

## Editorial Workflow

1. **Edition:** Public reader-facing news feed displaying only approved/published stories with **Sources & Further Reading** outbound links and **View as Reader** mode.
2. **Wire:** Ranked clusters and raw snapshots with niche/region/category/search filters. Multi-select items to **Open in Desk**, **Combine into 1 (N)** (up to 12 sources), or **Run All Pipelines (N)** (separate dossiers, up to 15 items). Already approved/published items are automatically hidden from the Wire to prevent duplicates.
3. **Desk:** 6-stage workbench (`01 Research` → `02 Rank` → `03 Draft` → `04 Verify` → `05 SEO` → `06 Editor QA`), **Preview as Reader**, Markdown export, and single-story approval/publish/revision/correction/retraction controls.
4. **Queue:** Approval list with live counts (`All Stories`, `Needs Approval`, `Approved`, `In Progress`, `Published`, `Rejected / Retracted`), inline actions, and batch **Approve All (N)** / **Publish All Approved (N)** buttons.
5. **Ops:** Live **Local AI Runtime & Processing Queue** health checks, feed circuit-breaker status, manual forced sweep, agent registry, and execution logs.

---

## API Reference

### Node.js / Express API (`http://localhost:3000`)

| Method & Path | Description |
| :--- | :--- |
| `GET /api/public/articles` | List published/updated stories for the public **Edition** (`niche`, `search`). |
| `GET /api/newsroom` | Fetch active Wire articles & clusters (excluding approved/scheduled/published/updated sources), feed statuses, fetch logs, stats, agents, agent logs, and monitoring summary. |
| `POST /api/feeds/fetch` | Trigger an immediate RSS collection sweep (`{ force?: boolean }`). |
| `GET /api/system/local-status` | Live health check of SQLite, FastAPI NLP service, Ollama/Qwen model, and processing job queue. |
| `POST /api/newsroom/discover-briefs` | Auto-brief top unbriefed, un-published clusters using the niche Research + Ranking flow. |
| `GET /api/stories` | List all editorial story dossiers sorted by `updatedAt`. |
| `POST /api/stories` | Create a story dossier from a `clusterId` or explicit `articleIds` (up to 12). |
| `POST /api/stories/:id/agents/:agent` | Run a single stage (`research`, `editor_rank`, `journalist`, `factcheck`, `seo`, `editor_qa`) or full `pipeline`. |
| `PATCH /api/stories/:id/transition` | Idempotent FSM transition (`approved`, `revision_requested`, `rejected`, `scheduled`, `published`, `updated`, `retracted`, `human_review`). |
| `DELETE /api/stories/:id` | Delete a story dossier (raw ingested articles remain preserved in SQLite). |

### Python FastAPI Intelligence Service (`http://127.0.0.1:8000/api/v1`)

| Method & Path | Description |
| :--- | :--- |
| `GET /api/v1/health` | Service liveness check. |
| `GET /api/v1/models/status` | Loaded/fallback status for FinBERT, spaCy, and MiniLM. |
| `POST /api/v1/sentiment` | Financial sentiment classification (`ProsusAI/finbert`). |
| `POST /api/v1/entities` | Entity extraction (spaCy + `data/company_master.json`). |
| `POST /api/v1/embeddings` | 384-d semantic vectors (`all-MiniLM-L6-v2`). |
| `POST /api/v1/classify` | Hybrid financial/tech/business category classification. |
| `POST /api/v1/process/article` | Full single-article cleaning, NLP enrichment, event & rank pipeline. |
| `POST /api/v1/cluster` | Semantic/entity event clustering. |
| `POST /api/v1/research/brief` | Evidence-based research brief construction. |
| `POST /api/v1/editorial/verify` | Claim-to-source verification & originality overlap audit. |
| `POST /api/v1/editorial/validate` | Final editorial compliance check. |

---

## Security & Originality

- **Zero External LLM Data Leakage:** All intelligence and generation run locally on your machine or fall back to deterministic rules; no third-party generative AI API key is sent or stored.
- **Prompt-Injection Fencing:** External RSS headlines and summaries are isolated before being passed to Ollama drafting/revision prompts.
- **Anti-Plagiarism & Attribution:** Deterministic 6-word n-gram scanning flags verbatim overlap outside attributed quotes and triggers automatic rewrites. Public reader pages omit backend hashes/IDs and link directly to original publishers.
- **No Secrets in Client UI:** All configuration lives in server-side environment variables.
