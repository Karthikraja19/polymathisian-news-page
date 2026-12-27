# High-Level Design (HLD) — Autonomous Multi-Agent AI Newsroom Platform

**Document Status:** Proposed Architecture (Pre-Implementation Review)  
**Platform Goal:** Multi-Agent Research, Editorial Intelligence, Verified Storytelling & Automated News Publishing  
**Architectural Style:** Modular Monolith with Isolated Worker Orchestration  

---

## 1. Executive Summary & Core Upgrades

This High-Level Design (HLD) builds on your proposed **Autonomous AI Newsroom** blueprint and upgrades it into a production-ready, defensible publishing architecture. The core vision remains unchanged:

> **Independent Niche Research Agents → Central Editorial Intelligence → Multi-Agent Content Production → Evidence-Based Verification & Human Gate → Public News Portal**

### Key Enhancements Added Over the Baseline Draft

| Area | Baseline Draft | Enhanced Architecture |
| :--- | :--- | :--- |
| **Deduplication** | Hash/URL deduplication only | **Two-stage deduplication**: canonical URL + SHA-256 hash **plus** semantic story clustering (`gemini-embedding-2` + vector similarity) so 12 articles covering the same RBI rate move collapse into **1 Story Cluster** with 12 corroborating sources. |
| **Fact-Checking** | LLM checking LLM draft | **Snapshot-grounded verification**: every collected source stores a normalized content snapshot + SHA-256 fingerprint + retrieval timestamp. Every factual claim in an article must map to a `source_id` + excerpt quote. |
| **Editorial Ranking** | General Chief Editor prompt | **Calibrated scoring + LLM synthesis**: combine deterministic signals (source authority, cross-outlet velocity, freshness, uniqueness) with structured rubric evaluation before spending deeper reasoning tokens. |
| **Orchestration** | Linear pipeline | **Explicit Finite State Machine (FSM)** with idempotency keys, max-2 revision loops, exponential backoff retries, and dead-letter quarantine for failed jobs. |
| **Model Routing** | Single model / generic Gemini/OpenAI | **Task-tiered Gemini routing** to cut token spend by ~60–75% while raising quality on deep research and verification. |
| **Security** | General note on untrusted input | **Untrusted-content sandboxing**: strict XML/delimiter fencing, JSON-schema-only outputs, safe URL allow-listing, zero direct code/tool execution from scraped payloads. |
| **Publishing Trust** | Article output on site | **Reader-facing transparency**: source attribution ledger, immutable **Corrections & Update Log**, `NewsArticle` JSON-LD SEO schema, and editorial disclosure metadata. |
| **Observability** | Basic logs | **Per-agent telemetry & FinOps guardrails**: token usage, latency, error rate, pass/revision rate, and hard daily cost budgets per agent. |

---

## 2. High-Level System Architecture

```text
┌────────────────────────────────────────────────────────────────────────────┐
│                          EXTERNAL DATA SOURCES                             │
│   Central Banks (Fed/ECB/RBI) · Regulators (SEBI/SEC) · RSS · Search APIs  │
│   Company Filings · Press Releases · Research Papers · Market Wires        │
└────────────────────────────────────┬───────────────────────────────────────┘
                                     │
                                     ▼
┌────────────────────────────────────────────────────────────────────────────┐
│                    1. DATA ACQUISITION & INGESTION LAYER                   │
│   RSS/Atom Collector · API Connectors · Web Article Extractor · PDF Parser │
│   Rate Limiter · Robots/Terms Check · ETag/Conditional GET · Circuit Break │
└────────────────────────────────────┬───────────────────────────────────────┘
                                     │
                                     ▼
┌────────────────────────────────────────────────────────────────────────────┐
│                   2. DATA PROCESSING & CLUSTERING LAYER                    │
│   HTML Sanitizer · Language/Region Tagger · Canonical URL Normalizer       │
│   SHA-256 Exact Dedupe · Vector Embedding & Semantic Story Clustering      │
│   Entity Extraction (Companies, Tickers, Regulators, People, Geographies)  │
└────────────────────────────────────┬───────────────────────────────────────┘
                                     │
                                     ▼
┌────────────────────────────────────────────────────────────────────────────┐
│               3. INDEPENDENT SPECIALIST RESEARCH AGENTS (MVP: 3)           │
│   ┌───────────────────┐  ┌───────────────────┐  ┌───────────────────────┐  │
│   │  Finance &        │  │  Technology &     │  │  Business &           │  │
│   │  Markets Agent    │  │  AI Agent         │  │  Corporate Agent      │  │
│   │  (Global + India) │  │  (Models/Chips)   │  │  (Earnings/M&A/Policy)│  │
│   └───────────────────┘  └───────────────────┘  └───────────────────────┘  │
│   Extensible registry: Science · World News · Energy · Policy (config-only)│
│   Each agent outputs a standardized, source-cited Research Brief JSON.     │
└────────────────────────────────────┬───────────────────────────────────────┘
                                     │
                                     ▼
┌────────────────────────────────────────────────────────────────────────────┐
│                    4. CENTRAL EDITORIAL INTELLIGENCE                       │
│   Chief Editor Orchestrator · Duplicate-Angle Guard · Coverage Balance     │
│   Newsworthiness Ranker (Authority + Velocity + Freshness + Novelty)       │
│   Story Selection & Assignment Queue · Brief Rejection with Reason Codes   │
└────────────────────────────────────┬───────────────────────────────────────┘
                                     │
                                     ▼
┌────────────────────────────────────────────────────────────────────────────┐
│                    5. CONTENT PRODUCTION & AUDIT LAYER                     │
│   ┌─────────────────┐  ┌─────────────────┐  ┌───────────────────────────┐  │
│   │ Journalist      │─▶│ Fact-Checker    │─▶│ Chief Editor QA Gate      │  │
│   │ Original Prose  │  │ Claim→Evidence  │  │ Revision Loop (max 2)     │  │
│   │ + Citations     │  │ Graph & Audit   │  │ Tone + Compliance Check   │  │
│   └─────────────────┘  └─────────────────┘  └─────────────┬─────────────┘  │
│                                                           │                │
│   ┌─────────────────┐  ┌─────────────────┐                │                │
│   │ SEO & Schema    │  │ Media Agent     │◀───────────────┘                │
│   │ Slugs · Meta    │  │ Editorial Visual│                                 │
│   │ JSON-LD · Tags  │  │ (Phase 2+)      │                                 │
│   └─────────────────┘  └─────────────────┘                                 │
└────────────────────────────────────┬───────────────────────────────────────┘
                                     │
                                     ▼
┌────────────────────────────────────────────────────────────────────────────┐
│                6. EDITORIAL APPROVAL & PUBLISHING ENGINE                   │
│   Human-in-the-Loop Desk (Approve / Revise / Reject / Hold / Override)     │
│   Scheduling Queue · Versioning · Corrections Log · Rollback/Retract       │
└────────────────────────────────────┬───────────────────────────────────────┘
                                     │
                                     ▼
┌────────────────────────────────────────────────────────────────────────────┐
│                        7. PUBLIC NEWS PLATFORM                             │
│   Front-Page Hierarchy · Niche Sections · Search · Topic/Entity Hubs       │
│   Article Reader w/ Sources & Corrections · RSS/Newsletter Syndication     │
└────────────────────────────────────────────────────────────────────────────┘

┌────────────────────────────────────────────────────────────────────────────┐
│                   SHARED DATA & INFRASTRUCTURE BACKBONE                    │
│   Primary DB (PostgreSQL + pgvector) · Object Storage (Snapshots & Media)  │
│   Durable Job Queue (Redis / DB Outbox) · Audit & Execution Logs           │
│   Secrets Manager · Cost/Quota Guardrails · Error Tracking & Alerts        │
└────────────────────────────────────────────────────────────────────────────┘
```

---

## 3. Common Agent Contract & Registry Architecture

Instead of hardcoding each agent independently, every agent implements a single **declarative manifest + runtime interface**. Adding a new niche (e.g., *Science* or *Energy*) requires **adding configuration and source feeds—no core orchestration rewrite**.

### Standard Agent Manifest

| Field | Purpose |
| :--- | :--- |
| `agent_id` | Unique slug (e.g., `research.finance.markets`, `editorial.fact_checker`) |
| `role` | `research` · `editor` · `journalist` · `fact_checker` · `seo` · `media` |
| `niche` | Domain scope (`Finance`, `Technology`, `Business`, etc.) |
| `source_allowlist` | Approved source IDs, regulators, and query definitions |
| `schedule` | Cron/interval trigger (e.g., every 30 min for markets, 2 hr for research digests) |
| `model_tier` | Mapped Gemini model + thinking budget (`low` / `medium` / `high`) |
| `system_prompt_version` | Immutable version hash for reproducibility and A/B quality evaluation |
| `output_schema` | Strict JSON Schema enforced on every response |
| `token_budget` | Max input/output tokens and daily spend cap per agent |
| `retry_policy` | Max retries, backoff curve, fallback behavior, dead-letter queue target |

### Standard Execution Envelope

Every agent call accepts a typed `AgentInput` (task ID, idempotency key, fenced source dossier, upstream artifacts) and returns a typed `AgentResult` (structured JSON output, token usage, latency, model version, warnings, confidence flags, and errors). All executions are recorded in `agent_execution_logs`.

---

## 4. Strategic AI Model Tiering (Cost & Quality Optimization)

Instead of sending every task to the heaviest reasoning model, route each workflow step to the optimal Gemini model tier:

| Task / Agent | Recommended Model | Thinking / Mode | Rationale |
| :--- | :--- | :--- | :--- |
| Cleaning, tagging, entity extraction, SEO slugs/meta | `gemini-3.5-flash-lite` | `minimal` / JSON | Ultra-fast, lowest cost for high-volume ingestion |
| Semantic story clustering & duplicate detection | `gemini-embedding-2` | Embeddings | Turns headlines/summaries into vectors for `pgvector` similarity |
| Calibrated rubric gates (newsworthiness, policy safety, publish-readiness score) | `gemini-decision-2` | Decisions API | Reliable calibrated scores/choices instead of noisy free-form LLM self-ratings |
| Standard Research Briefs & Chief Editor summaries | `gemini-helium` | `low`–`medium` | Strong structured synthesis with low latency |
| Deep multi-source synthesis & complex filings | `gemini-4-neon` | `high` / `xhigh` | Reserved for high-value selected stories (requires paid key) |
| Journalist drafting & Fact-Checker claim audit | `gemini-helium` | `medium`–`high` | Strong editorial prose and strict evidence alignment |
| Editorial feature photography & thumbnails | `gemini-3.1-flash-lite-image` | Phase 2 | Brand-consistent visuals without broken stock URLs |
| Audio morning briefing (optional Phase 2+) | `gemini-3.8-flash-lite-tts` | Phase 2+ | Turns approved stories into daily audio news briefs |

*Note: Only run expensive stages (Journalist, Fact-Checker, Media) on stories that pass Chief Editor selection—never on raw ingested feeds.*

---

## 5. Story Workflow Finite State Machine (FSM)

All editorial items move through strict, auditable states. No agent can skip a mandatory gate.

```text
DISCOVERED
   │  (exact dedupe + semantic clustering)
   ▼
CLUSTERED ──(below threshold / stale)──▶ ARCHIVED
   │
   ▼
RESEARCHING ──(retry exhausted)──▶ FAILED_DLQ (manual retry / inspect)
   │
   ▼
BRIEF_SUBMITTED
   │
   ├──(low score / duplicate angle)──▶ REJECTED_BRIEF
   ▼
SELECTED (assigned by Chief Editor)
   │
   ▼
DRAFTING (Journalist Agent)
   │
   ▼
FACT_CHECKING (Claim-to-Evidence Verification)
   │
   ├──(unverified claim; revision_count < 2)──▶ REVISION_REQUESTED ──▶ DRAFTING
   ├──(unverified claim; revision_count ≥ 2)──▶ HOLD_FOR_HUMAN
   ▼
EDITOR_QA (Chief Editor + SEO Metadata)
   │
   ▼
HUMAN_REVIEW  ◄─── Mandatory Gate (Configurable per niche/risk level)
   ├──(Reject)──▶ REJECTED
   ├──(Revise)──▶ REVISION_REQUESTED ──▶ DRAFTING
   ▼
APPROVED
   │
   ├──(Scheduled window)──▶ SCHEDULED
   ▼
PUBLISHED ──(Post-publish fix)──▶ UPDATED (public corrections log)
          └──(Critical error)──▶ RETRACTED (tombstone + reason)
```

### Editorial Autonomy Modes (Risk-Tiered)

1. **Assisted Mode (Recommended MVP):** Human approval required for **all** publications.
2. **Guided Mode (Phase 2):** Low-risk routine summaries with 100% supported claims and high source authority can enter a short timed publish queue; regulatory, earnings, legal, and market-moving stories **always** require human sign-off.
3. **Full Autonomy Mode (Future, selective):** Strictly limited to verified official-release summaries (e.g., verbatim calendar announcements) with automated post-publish anomaly rollback.

---

## 6. Evidence-Grounded Fact-Checking Design

The single largest failure mode of AI newsrooms is hallucination concealed by fluent prose. To prevent this:

1. **Immutable Source Snapshots:** Store fetched text, canonical URL, publisher, publication date, retrieval timestamp, and SHA-256 hash at ingest time.
2. **Atomic Claim Extraction:** The Fact-Checker breaks the drafted article into atomic claims (numbers, dates, quotes, policy actions, causal assertions).
3. **Source-Anchored Verification:** Each claim is matched to a specific `source_id` + verbatim supporting excerpt inside the snapshot.
4. **Hard Status Outcomes:**
   - `supported` — directly entailed by one or more source excerpts.
   - `partially_supported` — directional support, nuance or framing missing.
   - `unverified` — absent from dossier (triggers mandatory revision or human hold).
5. **Quote Policy:** Direct quotation marks are **prohibited** unless the exact substring exists in a stored primary source snapshot.

---

## 7. Security, Reliability & Cost Guardrails

### Security (Untrusted External Content)
- **Prompt-Injection Defense:** Wrap all external RSS, HTML, and PDF text inside strict structural delimiters and instruct models to treat enclosed text strictly as inert data, never instructions.
- **Strict Output Contracts:** All agent outputs must validate against strict JSON schemas before persistence; raw HTML is never rendered from model output.
- **SSRF & URL Protection:** Allow only `http://`/`https://` external URLs, enforce private-IP blocking in production web extractors, strict timeouts, and byte-size caps.
- **Auth & RBAC:** Separate `public_reader`, `editor`, `managing_editor`, and `admin` roles on the backend before multi-user launch.

### Reliability
- **Idempotency Keys:** Every job carries `(workflow_id, stage, input_hash)` so retries never create duplicate briefs or double-publish articles.
- **Feed Circuit Breakers:** Temporarily back off failing RSS/API feeds after repeated timeouts while healthy feeds keep running.
- **Dead-Letter Queue (DLQ):** Surface stuck or repeatedly failing jobs in the admin console with one-click replay.

### FinOps & Cost Control
- Pre-filter and cluster **before** calling research/editorial LLMs.
- Cache embeddings and extracted article text by canonical URL hash.
- Set per-agent daily token budgets and alert at 80% utilization.

---

## 8. Shared Data Model (Target Relational Schema)

Designed for **PostgreSQL + pgvector** (and cleanly mirrorable in a lightweight prototype store):

| Table | Purpose |
| :--- | :--- |
| `agents` | Declarative agent registry, schedules, prompt versions, model tiers, token caps |
| `sources` | Approved RSS/API feeds, niche mapping, authority score, health & circuit-breaker state |
| `collected_content` | Raw + cleaned ingested items, canonical URL, SHA-256 hash, snapshot ref, `embedding vector` |
| `story_clusters` | Semantically grouped coverage representing one real-world event across multiple outlets |
| `research_briefs` | Standardized outputs from niche research agents linked to `story_clusters` |
| `stories` | Editorial assignment records, FSM state, ranking breakdown, revision count, owner |
| `articles` | Versioned drafts, headlines, deck, structured body, SEO metadata, disclosure note |
| `article_claims` | Fact-check rows linking each atomic claim to `collected_content` excerpts & verdict |
| `article_sources` | Immutable many-to-many traceability from published article to original sources |
| `media_assets` | Generated/licensed visuals, alt text, aspect ratio, object storage key |
| `publishing_events` | Human decisions, scheduled publish times, live updates, corrections, retractions |
| `agent_execution_logs` | Every LLM/tool run: prompt version, model, tokens, latency, status, error payload |

---

## 9. Deployment Options & Stack Alignment

You have two clean deployment paths depending on where you want to run first:

### Path A — Full-Stack Web Platform (Current Live App Foundation)
Best for rapid interactive iteration, hosted cloud preview, and clean UI + API integration:
- **Frontend:** React 19 + TypeScript + Tailwind CSS (Unified **Public Reader Portal** + **Editorial Operations Desk**)
- **Backend:** Express (`server.ts`) with typed REST routes, FSM worker orchestration, and server-side `@google/genai`
- **Database Upgrade:** Move from local `data/financial_news.json` to **Cloud SQL (PostgreSQL + pgvector)** or **Firestore** once moving past single-user prototype stage
- **Scheduling:** In-process cron/interval for MVP; move to durable DB-backed job queue when scaling workers

### Path B — Python / FastAPI / LangGraph (Local VS Code + Miniconda Path)
Best if you prefer Python data engineering, LangGraph state graphs, and dedicated Celery/Redis workers:
- **API & Orchestration:** Python 3.12 + FastAPI + LangGraph (directly maps to the FSM in Section 5)
- **Ingestion & Workers:** `feedparser` + `httpx` + `trafilatura` + APScheduler / Celery + Redis
- **Database:** PostgreSQL + `pgvector` + SQLAlchemy/Alembic
- **Frontend:** Next.js or this existing React portal consuming the FastAPI REST API

*Recommendation:* Keep **one modular monolith** with clear folder boundaries (`acquisition/`, `processing/`, `agents/`, `editorial/`, `publishing/`, `web/`). Avoid Kubernetes, Kafka, or microservices until throughput exceeds thousands of articles per day.

---

## 10. Phased Implementation Roadmap & MVP Acceptance Criteria

| Phase | Milestone | Key Deliverable |
| :--- | :--- | :--- |
| **Phase 1** | Foundation & Data Layer | Relational schema, agent registry, source allowlist, unified public/admin shell |
| **Phase 2** | Ingestion & Clustering | Multi-niche RSS collectors, URL/content normalization, exact + semantic clustering |
| **Phase 3** | 3 Specialist Research Agents | Finance & Markets, Technology & AI, Business & Corporate producing standard briefs |
| **Phase 4** | Chief Editor & Ranking | Newsworthiness scoring, duplicate-angle checks, editorial selection queue |
| **Phase 5** | Production & Evidence Audit | Journalist drafting, snapshot-grounded Fact-Checker, max-2 revision loop, SEO agent |
| **Phase 6** | Publishing & Public Website | Human approval desk, scheduling, live public news portal, corrections log, JSON-LD |
| **Phase 7** | Scale & Rich Media | Visual Media Agent, morning audio briefings, newsletter export, RBAC & FinOps alerts |

### MVP v1.0 Scope
- **3 Research Agents:** Finance & Markets (Global + India), Technology & AI, Business & Corporate
- **4 Editorial Agents:** Chief Editor, Journalist, Fact-Checker, SEO & Metadata
- **1 Unified Platform:** Newsroom Operations Desk + Public News Website
- **1 Shared Database:** Full traceability from published article back to original sources and agent logs

### MVP Acceptance Criteria
1. All configured niche sources ingest automatically on schedule without single-feed failures halting the run.
2. Duplicate headlines covering the same event cluster cleanly into one story with multiple corroborating sources.
3. Specialist research agents generate schema-valid briefs strictly anchored to stored source snapshots.
4. Chief Editor ranks briefs and records explicit selection or rejection reasons.
5. Journalist generates original, source-attributed articles; Fact-Checker verifies atomic claims against source excerpts.
6. Drafts with unverified claims loop back for revision or stop at human hold (never auto-published).
7. Human editors can approve, request revision, reject, or post corrections with full audit history.
8. Approved articles appear cleanly on the public news portal with category filtering, search, source links, and SEO metadata.

---

## 11. Next Step Before Coding

Once you approve this HLD, please confirm two decisions so we can write the **Low-Level Design (LLD)** and begin Phase 1:

1. **Implementation Stack:** Continue building this directly inside the live **React + TypeScript + Express** app here (upgrading from the current Finance-only M1/M2 prototype to the full 3-niche Autonomous Newsroom + Public Website), **or** design the LLD specifically for your local **Python / FastAPI / LangGraph + Miniconda** repo?
2. **Database Target:** Start with **Cloud SQL (PostgreSQL + pgvector)** for production relational/vector support, or keep lightweight local storage while validating the workflow?
