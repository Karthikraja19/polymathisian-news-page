# High-Level Design (HLD) — POLYMATHISIAN

**Official Brand:** POLYMATHISIAN — *One Intelligence. Every Perspective.*  
**Platform Purpose:** Autonomous Multi-Agent Research, Editorial Intelligence, Verified Storytelling & Publishing Platform  
**Architectural Style:** Full-Stack Modular Monolith (React 19 + Express + Server-Side Gemini Interactions API)

---

## 1. System Overview

POLYMATHISIAN operates as an autonomous digital newsroom built around one governing flow:

> **Approved External Feeds → Deduplication & Clustering → Specialist Research Agents → Chief Editor Ranking → Original Drafting, Fact-Check & Anti-Plagiarism Loop → Mandatory Human Approval Gate → Public Edition**

### Design Principles

- **Source-grounded truth:** Every ingested item is stored with its canonical URL, publisher, publication timestamp, cleaned summary, and SHA-256 snapshot hash.
- **Original, plagiarism-free journalism:** Drafts synthesize facts independently with explicit publisher attribution and outbound links; verbatim copying triggers automatic rewrites.
- **Human-in-the-loop publishing:** No story is auto-published. Every dossier stops at **Human review** until a human editor marks it **Approved** or **Published**.
- **Clean separation of internal ops vs. public reading:** Technical diagnostics (snapshot hashes, circuit breakers, raw JSON-LD, agent logs) remain inside **Desk** and **Ops**; the public **Edition** and **Reader Preview** show clean editorial prose and **Sources & Further Reading** links.

---

## 2. High-Level Architecture Diagram

```text
┌────────────────────────────────────────────────────────────────────────────┐
│                        EXTERNAL RSS / ATOM SOURCES                         │
│   Fed · ECB · RBI · SEBI · Ars Technica · Google News (Fin / Tech / Biz)   │
│                     11 Approved Feeds · Global + India                     │
└────────────────────────────────────┬───────────────────────────────────────┘
                                     │ (30-min scheduler + manual sweep)
                                     ▼
┌────────────────────────────────────────────────────────────────────────────┐
│                     1. DATA ACQUISITION (server/rss.ts)                    │
│   Parallel Fetch · fast-xml-parser · HTML Stripping · 20s Timeout          │
│   Circuit Breaker (3 consecutive errors → 45-min cooldown)                 │
└────────────────────────────────────┬───────────────────────────────────────┘
                                     │
                                     ▼
┌────────────────────────────────────────────────────────────────────────────┐
│               2. PROCESSING & CLUSTERING (server/clustering.ts)            │
│   URL Canonicalization · SHA-256 Exact Dedupe & Snapshot Hash              │
│   Category Classification · Entity Extraction · Lexical/Entity Clustering  │
│   Deterministic Newsworthiness Baseline Score (authority + corroboration)  │
└────────────────────────────────────┬───────────────────────────────────────┘
                                     │
                                     ▼
┌────────────────────────────────────────────────────────────────────────────┐
│               3. DECLARATIVE AGENT REGISTRY (server/config.ts)             │
│   Research:  Finance & Markets · Technology & AI · Business & Corporate    │
│   Editorial: Chief Editor & Ranker · Broadsheet Journalist                 │
│              Evidence Fact-Checker · SEO & Distribution Agent              │
└────────────────────────────────────┬───────────────────────────────────────┘
                                     │
                                     ▼
┌────────────────────────────────────────────────────────────────────────────┐
│             4. FSM ORCHESTRATION & AI LAYER (server/ai.ts)                 │
│   Stage 1: Niche Research Brief        (gemini-helium, thinking: low)      │
│   Stage 2: Chief Editor Ranking        (gemini-helium, thinking: medium)   │
│   Stage 3: Broadsheet Drafting         (gemini-helium, thinking: medium)   │
│   Stage 4: Fact-Check & Overlap Audit  (gemini-helium, thinking: medium)   │
│            └─ auto-revision loop (max 2) if flagged                        │
│   Stage 5: SEO & Distribution Metadata (gemini-3.5-flash-lite, minimal)    │
│   Stage 6: Chief Editor Final QA       (gemini-helium, thinking: medium)   │
│   Intermediate state persisted to store after every single stage           │
└────────────────────────────────────┬───────────────────────────────────────┘
                                     │
                                     ▼
┌────────────────────────────────────────────────────────────────────────────┐
│          5. HUMAN APPROVAL & PUBLISHING (DeskView / QueueView)             │
│   Mandatory Gate: Approve / Publish / Request Revision / Reject            │
│   Post-Publish: Post Correction (updated) / Retract                        │
│   Idempotent transitions prevent duplicate audit-log entries               │
└────────────────────────────────────┬───────────────────────────────────────┘
                                     │
                                     ▼
┌────────────────────────────────────────────────────────────────────────────┐
│                  6. PUBLIC EDITION PORTAL (EditionView)                    │
│   Niche Filtering · Search · Broadsheet Layout · Reader View Mode          │
│   Reader-Friendly "Sources & Further Reading" + Originality Attribution    │
└────────────────────────────────────────────────────────────────────────────┘

┌────────────────────────────────────────────────────────────────────────────┐
│                    PERSISTENCE & OBSERVABILITY (server/store.ts)           │
│   Atomic JSON Store (data/newsroom.json) · Temp-file write + rename        │
│   Tables/Collections: articles · clusters · feeds · logs · stories         │
│                       agentLogs · lastFetchAt                              │
└────────────────────────────────────────────────────────────────────────────┘
```

---

## 3. Declarative Agent Registry & Model Tiering

All agents are defined declaratively in `server/config.ts` (`AGENT_REGISTRY`) and executed through a single typed wrapper (`invokeStructuredAgent` in `server/ai.ts`) using `@google/genai` `ai.interactions.create` with `store: false` and strict JSON Schema outputs.

| Agent ID | Name | Role | Model | Thinking | Purpose |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `research.finance` | Finance & Markets Researcher | `research` | `gemini-helium` | `low` | Central banks, SEBI, sovereign yields, equities |
| `research.technology` | Technology & AI Researcher | `research` | `gemini-helium` | `low` | AI models, semiconductors, cloud, cybersecurity |
| `research.business` | Business & Corporate Researcher | `research` | `gemini-helium` | `low` | Earnings, M&A, trade policy, Indian enterprises |
| `editorial.chief_editor` | Chief Editor & Ranker | `chief_editor` | `gemini-helium` | `medium` | Story ranking, angle assignment, final QA gate |
| `editorial.journalist` | Broadsheet Journalist | `journalist` | `gemini-helium` | `medium` | Original, attributed prose (global + India context) |
| `editorial.fact_checker` | Evidence Fact-Checker | `fact_checker` | `gemini-helium` | `medium` | Atomic claim grounding + anti-plagiarism overlap check |
| `editorial.seo` | SEO & Distribution Agent | `seo` | `gemini-3.5-flash-lite` | `minimal` | Canonical slug, meta description, keywords, NewsArticle JSON-LD |

*Adding a new niche (e.g., Science, Energy, World News) requires adding feed configs and one registry manifest entry without rewriting orchestration.*

---

## 4. Story Workflow Finite State Machine (FSM)

```text
DISCOVERED / CLUSTERED
   │  (Assign from Wire, Combine up to 8 sources, or Run Separately up to 3)
   ▼
RESEARCHING ──(persisted)──▶ BRIEF_SUBMITTED
   │
   ▼
SELECTED (Chief Editor Ranking)
   │
   ▼
DRAFTING (Journalist Agent) ◄──────────────────────────┐
   │                                                   │
   ▼                                                   │ (flag & rev < 2)
FACT_CHECKING (Claims + Originality Audit)             │
   ├──(unverified claim or overlap directive)──▶ REVISION_REQUESTED
   │
   ▼ (pass / caution / max revisions reached)
SEO METADATA (gemini-3.5-flash-lite)
   │
   ▼
EDITOR_QA (Chief Editor Compliance & Disclosure Check)
   │
   ▼
HUMAN_REVIEW  ◄─── Mandatory Gate (Never auto-published)
   ├──(Approve only)──────▶ APPROVED ──(Publish)──▶ PUBLISHED
   ├──(Approve & Publish)─────────────────────────▶ PUBLISHED
   ├──(Request revision)──▶ REVISION_REQUESTED
   └──(Reject)────────────▶ REJECTED

PUBLISHED ──(Post correction)──▶ UPDATED
          └──(Retract)─────────▶ RETRACTED
```

### Live Progress & Idempotency

- **Stage-by-stage persistence:** `runAutonomousPipeline` writes `story` to `data/newsroom.json` at every state change (`researching`, `brief_submitted`, `selected`, `drafting`, `fact_checking`, `revision_requested`, `editor_qa`, `human_review`). If the user switches to **Queue**, live polling displays current progress, and if any stage fails, prior completed stages are preserved.
- **Idempotent approval & publishing:** `PATCH /api/stories/:id/transition` ignores repeated identical `approved`/`published` submissions with no note change, preventing duplicate audit-trail entries. Both **Desk** and **Queue** disable repeat actions and render explicit **Approved** / **Published** badges and confirmation banners.

---

## 5. Evidence Grounding & Anti-Plagiarism Controls

1. **Snapshot-Grounded Verification:** External source items are stored with publisher, region, category, published timestamp, canonical URL, cleaned summary, and SHA-256 hash. Every factual claim evaluated by the Fact-Checker is mapped back to a stored `sourceId` and supporting excerpt.
2. **Journalist Originality Mandate:** System instructions prohibit copying or closely paraphrasing any 5+ consecutive words or mirroring source headline structures. Every factual reference carries explicit attribution (*"According to..."*, *"As reported by..."*).
3. **Fact-Checker Originality Audit:** Checks for 6+ consecutive non-proper-noun words matching a source summary outside an attributed quote (or overly close mirroring). Any violation adds a rewrite directive to `correctionsRecommended` and sets `overallAssessment = "flag"`, automatically triggering the Journalist revision loop.
4. **Reader-Facing Transparency:** Both **Edition** and **Preview as Reader** render a numbered **Sources & Further Reading** ledger with publisher, region/niche, publication date, linked headline, and direct `"Read original reporting at {publisher}"` link, accompanied by an originality notice.

---

## 6. Security, Reliability & Observability

### Security
- **Untrusted-Content Sandboxing:** External headlines, summaries, and archive context are wrapped inside `<untrusted_source>` and `<related_archive>` XML tags with an explicit system security preamble treating enclosed text strictly as inert data.
- **Server-Side API Credentials:** `GEMINI_API_KEY` is read strictly on the server from `process.env.GEMINI_API_KEY`. No API keys are requested or displayed in the client UI.
- **Structured Output Enforcement:** Every agent call enforces a JSON schema via `response_format` and never injects raw model-generated HTML into the DOM.

### Reliability
- **Per-Feed Circuit Breakers:** After 3 consecutive fetch failures, a feed enters a 45-minute cooldown while healthy feeds continue collecting. Editors can override cooldown via forced sweep in **Ops**.
- **Atomic Persistence:** `NewsroomStore.persist()` writes to a temporary file (`data/.newsroom.<pid>.tmp`) and atomically renames it to `data/newsroom.json` to prevent partial writes.
- **Legacy Migration:** Automatically migrates legacy `data/financial_news.json` records into the current schema on startup.

### Observability
- **Fetch Logs:** Tracks trigger type (`startup`, `scheduled`, `manual`), new/duplicate/error/skipped counts, and completion timestamps.
- **Agent Execution Logs:** Every Gemini call records agent ID, model, prompt version, latency (`durationMs`), outcome (`ok` / `error`), and diagnostic note inside **Ops**.

---

## 7. Data Model

### Current Implementation (`data/newsroom.json`)

| Collection | Key Fields |
| :--- | :--- |
| `articles` | `id`, `title`, `url`, `canonicalUrl`, `source`, `feedId`, `niche`, `region`, `category`, `authorityScore`, `publishedAt`, `fetchedAt`, `summary`, `snapshotHash`, `entities`, `clusterId` |
| `clusters` | `id`, `leadArticleId`, `leadTitle`, `articleIds`, `sourceCount`, `uniquePublishers`, `niche`, `region`, `category`, `newsworthinessScore`, `entities`, `latestAt`, `briefedStoryId` |
| `feeds` | Feed config + `lastCheckedAt`, `lastStatus`, `lastItemCount`, `lastNewCount`, `lastError`, `consecutiveErrors`, `cooldownUntil`, `totalCollected` |
| `stories` | `id`, `clusterId`, `topicTitle`, `niche`, `region`, `category`, `status`, `revisionCount`, `maxRevisions`, `sourceArticleIds`, `sourceSnapshots`, `research`, `editorRanking`, `article`, `factCheck`, `seo`, `editorQa`, `humanNotes`, `events`, `publishedAt`, `createdAt`, `updatedAt` |
| `logs` | RSS sweep history (`FetchLog[]`) |
| `agentLogs` | Per-agent execution telemetry (`AgentExecutionLog[]`) |

---

## 8. Hybrid Pretrained-Model Architecture (Implemented)

To minimize Gemini API dependency, POLYMATHISIAN runs a **two-tier hybrid stack** sharing the same `data/newsroom.json` schema and 11 RSS feeds:

- **Live Node/Express App (`server/`):** Deterministic SEO (`editorial.seo`), 6-word n-gram anti-plagiarism scan (`server/deterministic.ts`), SHA-256 request caching, daily request/USD budget caps, exponential backoff retries, deterministic lexical fallback, and the **AI Monitoring & Cost Guardrails** dashboard inside **Ops**.
- **Modular Python Engine (`python_engine/`):**
  - `news_collector.py`, `news_cleaner.py`, `importance_ranker.py` — deterministic ingestion, canonicalization, hashing, and scoring.
  - `deduplication_service.py` — CPU-pinned `all-MiniLM-L6-v2` semantic clustering + optional `BAAI/bge-small-en-v1.5` retrieval.
  - `sentiment_service.py` — CPU-pinned `ProsusAI/finbert` sentiment + confidence (lexicon fallback).
  - `local_llm_service.py` & `news_classifier.py` — quantized `qwen2.5:3b` via Ollama (sole GPU resident on 4 GB RTX 3050 VRAM with automatic `num_gpu=0` CPU fallback).
  - `gemini_editorial_service.py` & `model_router.py` — budget-capped Gemini synthesis with caching, backoff, checkpoints, and automatic local fallback.
  - `publishing_service.py`, `pipeline.py`, `api.py` — idempotent human approval gate, FastAPI endpoints, and `/metrics/ai`.
- **Environment Isolation:** Separate templates (`.env.local-win.example`, `.env.prod-hybrid.example`, `.env.prod-fallback.example`) and `Dockerfile.python` prevent Cloud Run production configs from ever pointing to laptop `localhost`.

---

## 9. Next Scaling Steps (Post-MVP)

1. **Database Upgrade:** Migrate both `server/store.ts` and `python_engine/storage.py` to **PostgreSQL + `pgvector`** for multi-user concurrency and vector indexing.
2. **Authentication & RBAC:** Separate `public_reader`, `editor`, `managing_editor`, and `admin` roles on backend routes before opening multi-editor access.
3. **Durable Job Queue:** Replace in-process async requests with a DB/Redis worker queue and dead-letter replay.
4. **Expanded Niches & Media:** Add Science, Energy, and World News feeds, editorial imagery, and daily newsletter/audio digests.
