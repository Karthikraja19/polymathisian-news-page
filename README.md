# POLYMATHISIAN

*One Intelligence. Every Perspective.*

**POLYMATHISIAN** is an autonomous, multi-agent AI newsroom and editorial publishing platform covering **Finance**, **Technology**, and **Business** across **Global** and **India** beats. It ingests approved RSS/Atom feeds on a 30-minute schedule, deduplicates and clusters overlapping coverage, runs a 6-stage Gemini-powered editorial workflow with snapshot-grounded fact-checking and anti-plagiarism enforcement, and requires human editorial approval before articles appear on the public **Edition**.

---

## Key Features

- **Automated Multi-Niche Ingestion:** Monitors 11 approved feeds (Federal Reserve, ECB, RBI, SEBI, Google News Finance/India Markets/AI & Cloud/India Tech/Global & Indian Corporate, and Ars Technica) every 30 minutes with per-feed timeouts and circuit breakers.
- **Two-Stage Deduplication & Story Clustering:** Canonical URL + SHA-256 snapshot hashing removes exact duplicates, while lexical + entity clustering groups overlapping headlines into ranked story clusters.
- **7-Agent Declarative Registry:**
  - *Finance & Markets Researcher* (`research.finance`)
  - *Technology & AI Researcher* (`research.technology`)
  - *Business & Corporate Researcher* (`research.business`)
  - *Chief Editor & Ranker* (`editorial.chief_editor`)
  - *Broadsheet Journalist* (`editorial.journalist`)
  - *Evidence Fact-Checker* (`editorial.fact_checker`)
  - *SEO & Distribution Agent* (`editorial.seo`)
- **6-Stage FSM Pipeline with Auto-Revision Loop:** Runs Research → Rank → Draft → Verify → SEO → Editor QA, persisting state after every stage and automatically looping back for up to **2 rewrites** when the Fact-Checker flags unverified claims or verbatim overlap.
- **Multi-Select Pipeline Controls:** Select multiple items on the **Wire** tab to either **Combine & Run** (up to 8 sources synthesized into one dossier) or **Run Separately** (up to 3 individual stories queued straight into the Approval List).
- **Anti-Plagiarism & Source Attribution:** Journalist instructions forbid copying or closely paraphrasing source text; Fact-Checker audits both factual grounding and verbatim overlap. Public reader pages omit backend hashes/JSON-LD and display clean **Sources & Further Reading** links to every original publisher.
- **Mandatory Human Approval Gate:** Stories stop at **Human review** before publication. Editors can **Approve**, **Publish**, **Request revision**, **Reject**, **Post correction**, or **Retract** from either the **Desk** or the **Queue & Approval List**, with explicit **Approved** / **Published** states and idempotent backend transitions.
- **Public Edition & Reader View:** Clean broadsheet reader portal with niche filters, search, **Preview as Reader** for drafts, and **View as Reader** mode (hiding internal newsroom navigation).

---

## Project Structure

```text
.
├── server.ts                  # Express server, REST API, 30-min scheduler, Vite middleware
├── server/
│   ├── config.ts              # 11 RSS feeds, 7-agent registry, circuit-breaker & category rules
│   ├── clustering.ts          # URL canonicalization, SHA-256 snapshot hashing, story clustering
│   ├── rss.ts                 # Parallel RSS/Atom fetcher with HTML sanitization & circuit breakers
│   ├── store.ts               # Atomic JSON persistence (data/newsroom.json) & query helpers
│   └── ai.ts                  # Server-side @google/genai orchestration & FSM pipeline
├── src/
│   ├── App.tsx                # Top-level shell, live polling, Reader View & workflow handlers
│   ├── index.css              # Tailwind CSS v4 theme tokens (dark navy/charcoal/cyan aesthetic)
│   ├── lib/
│   │   ├── api.ts             # Typed REST client
│   │   ├── format.ts          # Date/status helpers, Markdown export & JSON-LD builder (Desk SEO)
│   │   └── types.ts           # Shared TypeScript interfaces
│   └── components/
│       ├── Header.tsx         # 3-zone top bar (Brand · Tabs · Fetch News)
│       ├── EditionView.tsx    # Public news portal with Sources & Further Reading
│       ├── WireView.tsx       # Clusters & snapshot monitor with multi-select pipeline bar
│       ├── DeskView.tsx       # 6-stage agent workbench, Reader Preview & approval controls
│       ├── QueueView.tsx      # Approval list & workflow archive with counts & inline actions
│       └── OpsView.tsx        # Feed health, fetch history, agent registry & execution logs
├── data/
│   └── newsroom.json          # Local persistent store (auto-created at runtime)
├── .env.example               # Environment variable template
├── README.md                  # Project overview & setup guide
└── HIGH_LEVEL_DESIGN.md       # System architecture & technical design document
```

---

## Getting Started

### Prerequisites

- **Node.js** 20+
- **Gemini API Key** configured as `GEMINI_API_KEY` in your server environment / Secrets panel (never exposed in client UI).

### Environment Variables

Copy `.env.example` to `.env` for local runs:

```env
GEMINI_API_KEY="YOUR_GEMINI_API_KEY"
APP_URL="http://localhost:3000"
```

### Scripts

```bash
# Install dependencies
npm install

# Run full-stack dev server (Express + Vite middleware on port 3000)
npm run dev

# Type-check codebase
npm run lint

# Build production frontend bundle
npm run build

# Start production server
npm start
```

---

## Editorial Workflow

1. **Edition:** Public reader-facing news feed showing only human-approved & published stories, with **Sources & Further Reading** outbound links and **View as Reader** mode.
2. **Wire:** Live feed monitor with niche/region/category/search filters. Select one or more clusters or articles to **Open in Desk**, **Combine & Run** (1 multi-source dossier, up to 8 sources), or **Run Separately** (up to 3 individual stories).
3. **Desk:** 6-stage workbench (`01 Research` → `02 Rank` → `03 Draft` → `04 Verify` → `05 SEO` → `06 Editor QA`), **Preview as Reader**, Markdown export, and **Human Approval & Publishing** controls (`Approved` / `Published` confirmations).
4. **Queue:** Editorial queue and approval list with live tab counts (`All Stories`, `Needs Approval`, `Approved`, `In Progress`, `Published`, `Rejected / Retracted`), multi-source previews, and one-click **Approve** / **Publish** buttons.
5. **Ops:** Feed circuit-breaker status, manual forced sweep, declarative agent registry, and per-agent execution logs.

---

## REST API Summary

| Method & Path | Description |
| :--- | :--- |
| `GET /api/public/articles` | List published/updated articles for the public **Edition** (`niche`, `search` filters). |
| `GET /api/newsroom` | Fetch articles, ranked clusters, feed statuses, fetch logs, stats, agents, and agent logs. |
| `POST /api/feeds/fetch` | Trigger an immediate RSS collection sweep (`{ force?: boolean }`). |
| `POST /api/newsroom/discover-briefs` | Auto-brief top unbriefed clusters using the niche Research Agent + Chief Editor Ranker. |
| `GET /api/stories` | List all editorial story dossiers sorted by `updatedAt`. |
| `POST /api/stories` | Create a story dossier from a `clusterId` or explicit `articleIds`. |
| `POST /api/stories/:id/agents/:agent` | Run a single stage (`research`, `editor_rank`, `journalist`, `factcheck`, `seo`, `editor_qa`) or full `pipeline`. |
| `PATCH /api/stories/:id/transition` | Idempotent FSM transition (`approved`, `revision_requested`, `rejected`, `scheduled`, `published`, `updated`, `retracted`, `human_review`). |
| `DELETE /api/stories/:id` | Delete a story dossier. |

---

## Security & Originality

- **Prompt-Injection Fencing:** All external RSS headlines and summaries are wrapped inside inert `<untrusted_source>` and `<related_archive>` XML delimiters before being passed to Gemini or Qwen.
- **Server-Side AI Only:** `@google/genai` runs strictly on the server with `store: false`, daily request/USD caps, input-hash caching, exponential backoff, and structured JSON schema responses.
- **Anti-Plagiarism Policy:** Deterministic 6-word n-gram scanning runs before fact-checking and automatically triggers rewrites on verbatim overlap outside attributed quotes.
- **Reader Privacy & Cleanliness:** Internal snapshot hashes, backend IDs, and raw JSON-LD are kept inside the internal **Desk** and excluded from public reader pages.

---

## Hybrid Python Pretrained-Model Engine (`python_engine/`)

A modular Python orchestration engine coexists alongside the live React + Express app (sharing the exact same `data/newsroom.json` schema and 11 approved RSS feeds) to offload routine ML work from Gemini onto pretrained open-source models:

- **Deduplication & Semantic Clustering (`deduplication_service.py`):** Exact URL/SHA-256 dedupe + CPU-pinned `all-MiniLM-L6-v2` (optional `BAAI/bge-small-en-v1.5` retrieval via `ENABLE_BGE_RETRIEVAL=true`).
- **Financial Sentiment (`sentiment_service.py`):** CPU-pinned `ProsusAI/finbert` (`positive`/`negative`/`neutral` + confidence) with deterministic lexicon fallback.
- **Categorization & Extraction (`local_llm_service.py`, `news_classifier.py`):** Quantized `qwen2.5:3b` via Ollama (sole GPU resident on 4 GB VRAM, automatic `num_gpu=0` CPU fallback if VRAM is insufficient).
- **Deterministic Pipeline Services:** `news_collector.py`, `news_cleaner.py`, `importance_ranker.py`, `publishing_service.py`.
- **Guardrailed Cloud Routing:** `gemini_editorial_service.py` + `model_router.py` restrict Gemini to selected high-value research/drafting with daily caps, caching, retries, checkpoints, and automatic fallback to local Qwen/deterministic mode.
- **FastAPI Companion (`api.py`):** Exposes `/health`, `/metrics/ai`, `/feeds/fetch`, `/clusters/{id}/produce`, `/stories`, and `/stories/{id}/transition`.

### Local Windows 11 Setup (Miniconda + RTX 3050 4 GB VRAM)

```powershell
& "C:\Users\karth\miniconda3\Scripts\conda.exe" env create -f python_engine\environment.yml
& "C:\Users\karth\miniconda3\Scripts\activate.bat" polymathisian
ollama pull qwen2.5:3b
Copy-Item .env.local-win.example .env -Force

# Run unit + integration tests
pytest python_engine/tests

# Run one hybrid ingestion + enrichment cycle
python -m python_engine.pipeline

# Start the FastAPI companion service
uvicorn python_engine.api:app --host 127.0.0.1 --port 8000
```

### Deployment Profiles (No `localhost` Assumptions on Cloud Run)

- **`.env.local-win.example`:** Windows 11 laptop (`all-MiniLM-L6-v2` + `FinBERT` on CPU, `qwen2.5:3b` on RTX 3050 via `http://127.0.0.1:11434`).
- **`.env.prod-hybrid.example`:** Google Cloud Run paired with an externally hosted inference endpoint (`OLLAMA_BASE_URL`) via `Dockerfile.python`.
- **`.env.prod-fallback.example`:** Standalone Cloud Run fallback (`LOCAL_LLM_ENABLED=false`) using deterministic SEO, n-gram anti-plagiarism, ranking, and strictly capped/cached Gemini calls.

### Node Unit Tests

```bash
node --test server/deterministic.test.ts
```
