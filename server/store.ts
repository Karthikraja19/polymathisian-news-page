import fs from "fs";
import path from "path";
import crypto from "crypto";
import { DatabaseSync } from "node:sqlite";
import type {
  AgentExecutionLog,
  AiMonitoringSummary,
  Article,
  Category,
  ExecutionProvider,
  FeedStatus,
  FetchLog,
  JobQueueSummary,
  ModelLatencySummary,
  NewsroomStats,
  Niche,
  PublishingEvent,
  Region,
  StoryCluster,
  StoryRecord,
  StoryStatus,
} from "../src/lib/types.ts";
import {
  AGENT_REGISTRY,
  CIRCUIT_BREAKER_COOLDOWN_MS,
  CIRCUIT_BREAKER_THRESHOLD,
  COMPANY_MASTER_FILE,
  DATA_DIR,
  DB_FILE,
  FEEDS,
  FETCH_INTERVAL_MINUTES,
  GEMINI_DAILY_BUDGET_USD,
  GEMINI_MAX_REQUESTS_PER_DAY,
  LEGACY_DB_FILE,
  MAX_AGENT_LOGS,
  MAX_AI_CACHE_ENTRIES,
  MAX_AUTO_REVISIONS,
  MAX_FETCH_LOGS,
  MAX_STORED_ARTICLES,
  SCHEMA_FILE,
  SQLITE_DB_FILE,
} from "./config.ts";
import { buildStoryClusters, canonicalizeUrl, computeSnapshotHash, extractEntities } from "./clustering.ts";

interface AiCacheEntry {
  value: unknown;
  model: string;
  inputTokens: number;
  outputTokens: number;
  createdAt: string;
}

interface CompanyMasterEntry {
  name: string;
  type: string;
  ticker: string | null;
  exchange: string | null;
  sector: string | null;
  region: string;
  aliases: string[];
}

function safeJsonParse<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function createInitialFeedStatuses(): Record<string, FeedStatus> {
  const map: Record<string, FeedStatus> = {};
  for (const feed of FEEDS) {
    map[feed.id] = {
      id: feed.id,
      name: feed.name,
      url: feed.url,
      niche: feed.niche,
      region: feed.region,
      authorityScore: feed.authorityScore,
      description: feed.description,
      lastCheckedAt: null,
      lastStatus: "pending",
      lastItemCount: 0,
      lastNewCount: 0,
      lastError: null,
      consecutiveErrors: 0,
      cooldownUntil: null,
      totalCollected: 0,
    };
  }
  return map;
}

class NewsroomStore {
  private sqlite: DatabaseSync;
  private isFetching = false;
  private nextScheduledFetchAt: string | null = null;
  private aiCache = new Map<string, AiCacheEntry>();
  private lastFetchAt: string | null = null;

  constructor() {
    this.ensureDir();
    this.sqlite = new DatabaseSync(SQLITE_DB_FILE);
    this.initSchema();
    this.seedFeedsIfMissing();
    this.seedCompanyMaster();
    this.migrateJsonIfEmpty();
    const meta = this.sqlite.prepare("SELECT value FROM metadata WHERE key = ?").get("last_fetch_at") as
      | { value: string }
      | undefined;
    this.lastFetchAt = meta?.value ?? null;
    this.rebuildClusters();
  }

  private ensureDir(): void {
    const dir = path.dirname(SQLITE_DB_FILE);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
  }

  private initSchema(): void {
    if (fs.existsSync(SCHEMA_FILE)) {
      const sql = fs.readFileSync(SCHEMA_FILE, "utf-8");
      this.sqlite.exec(sql);
      return;
    }
    // Minimal inline safety fallback if schema.sql is absent.
    this.sqlite.exec("PRAGMA journal_mode = DELETE; PRAGMA synchronous = FULL; PRAGMA busy_timeout = 5000;");
  }

  private seedFeedsIfMissing(): void {
    const upsert = this.sqlite.prepare(`
      INSERT INTO feeds (
        id, name, url, niche, region, authority_score, description,
        last_checked_at, last_status, last_item_count, last_new_count,
        last_error, consecutive_errors, cooldown_until, total_collected
      ) VALUES (?, ?, ?, ?, ?, ?, ?, NULL, 'pending', 0, 0, NULL, 0, NULL, 0)
      ON CONFLICT(id) DO UPDATE SET
        name = excluded.name,
        url = excluded.url,
        niche = excluded.niche,
        region = excluded.region,
        authority_score = excluded.authority_score,
        description = excluded.description
    `);
    for (const feed of FEEDS) {
      upsert.run(
        feed.id,
        feed.name,
        feed.url,
        feed.niche,
        feed.region,
        feed.authorityScore,
        feed.description
      );
    }
  }

  private seedCompanyMaster(): void {
    if (!fs.existsSync(COMPANY_MASTER_FILE)) return;
    try {
      const raw = JSON.parse(fs.readFileSync(COMPANY_MASTER_FILE, "utf-8")) as CompanyMasterEntry[];
      const stmt = this.sqlite.prepare(`
        INSERT INTO entities (id, name, entity_type, ticker, exchange, sector, aliases_json, region)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(name) DO UPDATE SET
          entity_type = excluded.entity_type,
          ticker = excluded.ticker,
          exchange = excluded.exchange,
          sector = excluded.sector,
          aliases_json = excluded.aliases_json,
          region = excluded.region
      `);
      for (const item of raw) {
        const id = crypto.createHash("sha1").update(item.name.toLowerCase()).digest("hex").slice(0, 12);
        stmt.run(
          id,
          item.name,
          item.type,
          item.ticker ?? null,
          item.exchange ?? null,
          item.sector ?? null,
          JSON.stringify(item.aliases ?? []),
          item.region ?? "Global"
        );
      }
    } catch (err) {
      console.error("[NewsroomStore] Could not seed company_master.json:", err);
    }
  }

  private migrateJsonIfEmpty(): void {
    const countRow = this.sqlite
      .prepare("SELECT COUNT(*) as cnt FROM articles")
      .get() as { cnt: number };
    const storyCountRow = this.sqlite
      .prepare("SELECT COUNT(*) as cnt FROM stories")
      .get() as { cnt: number };
    if (countRow.cnt > 0 || storyCountRow.cnt > 0) return;

    const sourceJson = fs.existsSync(DB_FILE)
      ? DB_FILE
      : fs.existsSync(LEGACY_DB_FILE)
      ? LEGACY_DB_FILE
      : null;
    if (!sourceJson) return;

    try {
      const parsed = JSON.parse(fs.readFileSync(sourceJson, "utf-8")) as Record<string, unknown>;
      const rawArticles = Array.isArray(parsed.articles)
        ? (parsed.articles as Array<Record<string, unknown>>)
        : [];
      const rawStories = Array.isArray(parsed.stories)
        ? (parsed.stories as StoryRecord[])
        : [];
      const rawLogs = Array.isArray(parsed.logs) ? (parsed.logs as FetchLog[]) : [];
      const rawAgentLogs = Array.isArray(parsed.agentLogs)
        ? (parsed.agentLogs as AgentExecutionLog[])
        : [];
      const rawFeeds =
        parsed.feeds && typeof parsed.feeds === "object"
          ? (parsed.feeds as Record<string, Partial<FeedStatus>>)
          : {};

      const defaultFeeds = createInitialFeedStatuses();

      this.sqlite.exec("BEGIN IMMEDIATE TRANSACTION");
      try {
        // Feeds
        const feedStmt = this.sqlite.prepare(`
          INSERT INTO feeds (
            id, name, url, niche, region, authority_score, description,
            last_checked_at, last_status, last_item_count, last_new_count,
            last_error, consecutive_errors, cooldown_until, total_collected
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(id) DO UPDATE SET
            last_checked_at = excluded.last_checked_at,
            last_status = excluded.last_status,
            last_item_count = excluded.last_item_count,
            last_new_count = excluded.last_new_count,
            last_error = excluded.last_error,
            consecutive_errors = excluded.consecutive_errors,
            cooldown_until = excluded.cooldown_until,
            total_collected = excluded.total_collected
        `);
        for (const feed of FEEDS) {
          const old = rawFeeds[feed.id];
          const merged = { ...defaultFeeds[feed.id], ...old };
          feedStmt.run(
            feed.id,
            feed.name,
            feed.url,
            feed.niche,
            feed.region,
            feed.authorityScore,
            feed.description,
            merged.lastCheckedAt ?? null,
            merged.lastStatus ?? "pending",
            merged.lastItemCount ?? 0,
            merged.lastNewCount ?? 0,
            merged.lastError ?? null,
            merged.consecutiveErrors ?? 0,
            merged.cooldownUntil ?? null,
            merged.totalCollected ?? 0
          );
        }

        // Articles + FTS
        const artStmt = this.sqlite.prepare(`
          INSERT OR IGNORE INTO articles (
            id, title, url, canonical_url, source, feed_id, niche, region, category,
            authority_score, published_at, fetched_at, summary, cleaned_text,
            snapshot_hash, entities_json, cluster_id, language, processing_status
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'en', 'completed')
        `);
        const ftsStmt = this.sqlite.prepare(`
          INSERT INTO articles_fts (id, title, summary, source, entities)
          VALUES (?, ?, ?, ?, ?)
        `);
        for (const a of rawArticles) {
          const title = typeof a.title === "string" ? a.title : "";
          const url = typeof a.url === "string" ? a.url : "";
          const summary = typeof a.summary === "string" ? a.summary : "";
          const canonical =
            typeof a.canonicalUrl === "string" ? a.canonicalUrl : canonicalizeUrl(url);
          const id = typeof a.id === "string" ? a.id : this.createArticleId(canonical, title);
          const entities = Array.isArray(a.entities)
            ? (a.entities as string[])
            : extractEntities(title, summary);
          const info = artStmt.run(
            id,
            title,
            url,
            canonical,
            typeof a.source === "string" ? a.source : "Unknown",
            typeof a.feedId === "string" ? a.feedId : "gnews-global-finance",
            (a.niche === "Technology" || a.niche === "Business" ? a.niche : "Finance") as Niche,
            (a.region === "India" ? "India" : "Global") as Region,
            (typeof a.category === "string" ? a.category : "Markets") as Category,
            typeof a.authorityScore === "number" ? a.authorityScore : 78,
            typeof a.publishedAt === "string" ? a.publishedAt : null,
            typeof a.fetchedAt === "string" ? a.fetchedAt : new Date().toISOString(),
            summary,
            `${title}. ${summary}`.trim(),
            typeof a.snapshotHash === "string"
              ? a.snapshotHash
              : computeSnapshotHash(title, summary, canonical),
            JSON.stringify(entities),
            typeof a.clusterId === "string" ? a.clusterId : ""
          );
          if (Number(info.changes) > 0) {
            ftsStmt.run(
              id,
              title,
              summary,
              typeof a.source === "string" ? a.source : "Unknown",
              entities.join(" ")
            );
          }
        }

        // Stories + editorial_events
        for (const story of rawStories) {
          this.writeStoryRow(story);
        }

        // Fetch logs
        const logStmt = this.sqlite.prepare(`
          INSERT OR IGNORE INTO fetch_logs (
            id, started_at, completed_at, trigger_type, new_count,
            duplicate_count, error_count, skipped_count, duration_ms
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        `);
        for (const l of rawLogs) {
          logStmt.run(
            l.id,
            l.startedAt,
            l.completedAt,
            l.trigger,
            l.newCount ?? 0,
            l.duplicateCount ?? 0,
            l.errorCount ?? 0,
            l.skippedCount ?? 0,
            l.durationMs ?? 0
          );
        }

        // Historical model runs
        const runStmt = this.sqlite.prepare(`
          INSERT OR IGNORE INTO model_runs (
            id, agent_id, agent_name, story_id, model, provider, prompt_version,
            duration_ms, input_tokens, output_tokens, estimated_cost_usd,
            cache_hit, fallback_used, status, note, error_message, executed_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `);
        for (const r of rawAgentLogs) {
          runStmt.run(
            r.id,
            r.agentId,
            r.agentName,
            r.storyId,
            r.model,
            r.provider ?? (r.model === "deterministic" ? "deterministic" : "gemini"),
            r.promptVersion,
            r.durationMs ?? 0,
            r.inputTokens ?? 0,
            r.outputTokens ?? 0,
            r.estimatedCostUsd ?? 0,
            r.cacheHit ? 1 : 0,
            r.fallbackUsed ? 1 : 0,
            r.status,
            r.note ?? "",
            r.errorMessage ?? null,
            r.executedAt
          );
        }

        if (typeof parsed.lastFetchAt === "string") {
          this.sqlite
            .prepare(
              "INSERT INTO metadata (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value"
            )
            .run("last_fetch_at", parsed.lastFetchAt);
        }
        this.sqlite
          .prepare(
            "INSERT INTO metadata (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value"
          )
          .run("migrated_from_json_at", new Date().toISOString());

        this.sqlite.exec("COMMIT");
        console.log(
          `[NewsroomStore] Migrated ${rawArticles.length} articles, ${rawStories.length} stories, ${rawLogs.length} fetch logs, and ${rawAgentLogs.length} model runs from JSON into SQLite.`
        );
      } catch (err) {
        this.sqlite.exec("ROLLBACK");
        throw err;
      }
    } catch (err) {
      console.error("[NewsroomStore] JSON→SQLite migration error:", err);
    }
  }

  private mapArticleRow(row: Record<string, unknown>): Article {
    return {
      id: String(row.id),
      title: String(row.title),
      url: String(row.url),
      canonicalUrl: String(row.canonical_url),
      source: String(row.source),
      feedId: String(row.feed_id),
      niche: row.niche as Niche,
      region: row.region as Region,
      category: row.category as Category,
      authorityScore: Number(row.authority_score ?? 75),
      publishedAt: row.published_at ? String(row.published_at) : null,
      fetchedAt: String(row.fetched_at),
      summary: String(row.summary ?? ""),
      snapshotHash: String(row.snapshot_hash),
      entities: safeJsonParse<string[]>(row.entities_json as string, []),
      clusterId: String(row.cluster_id ?? ""),
    };
  }

  private mapStoryRow(row: Record<string, unknown>): StoryRecord {
    return {
      id: String(row.id),
      clusterId: row.cluster_id ? String(row.cluster_id) : null,
      topicTitle: String(row.topic_title),
      niche: row.niche as Niche,
      region: row.region as Region,
      category: row.category as Category,
      status: row.status as StoryStatus,
      revisionCount: Number(row.revision_count ?? 0),
      maxRevisions: Number(row.max_revisions ?? MAX_AUTO_REVISIONS),
      newsworthinessScore: Number(row.newsworthiness_score ?? 50),
      customAngle: String(row.custom_angle ?? ""),
      sourceArticleIds: safeJsonParse<string[]>(row.source_article_ids_json as string, []),
      sourceSnapshots: safeJsonParse<StoryRecord["sourceSnapshots"]>(
        row.source_snapshots_json as string,
        []
      ),
      research: row.research_json
        ? safeJsonParse<StoryRecord["research"]>(row.research_json as string, undefined)
        : undefined,
      editorRanking: row.editor_ranking_json
        ? safeJsonParse<StoryRecord["editorRanking"]>(row.editor_ranking_json as string, undefined)
        : undefined,
      article: row.article_json
        ? safeJsonParse<StoryRecord["article"]>(row.article_json as string, undefined)
        : undefined,
      factCheck: row.fact_check_json
        ? safeJsonParse<StoryRecord["factCheck"]>(row.fact_check_json as string, undefined)
        : undefined,
      seo: row.seo_json
        ? safeJsonParse<StoryRecord["seo"]>(row.seo_json as string, undefined)
        : undefined,
      editorQa: row.editor_qa_json
        ? safeJsonParse<StoryRecord["editorQa"]>(row.editor_qa_json as string, undefined)
        : undefined,
      humanNotes: String(row.human_notes ?? ""),
      scheduledFor: row.scheduled_for ? String(row.scheduled_for) : null,
      publishedAt: row.published_at ? String(row.published_at) : null,
      retractedReason: row.retracted_reason ? String(row.retracted_reason) : null,
      events: safeJsonParse<PublishingEvent[]>(row.events_json as string, []),
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    };
  }

  private writeStoryRow(story: StoryRecord): void {
    this.sqlite
      .prepare(`
        INSERT INTO stories (
          id, cluster_id, topic_title, niche, region, category, status,
          revision_count, max_revisions, newsworthiness_score, custom_angle,
          source_article_ids_json, source_snapshots_json, research_json,
          editor_ranking_json, article_json, fact_check_json, seo_json,
          editor_qa_json, human_notes, scheduled_for, published_at,
          retracted_reason, events_json, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          cluster_id = excluded.cluster_id,
          topic_title = excluded.topic_title,
          niche = excluded.niche,
          region = excluded.region,
          category = excluded.category,
          status = excluded.status,
          revision_count = excluded.revision_count,
          max_revisions = excluded.max_revisions,
          newsworthiness_score = excluded.newsworthiness_score,
          custom_angle = excluded.custom_angle,
          source_article_ids_json = excluded.source_article_ids_json,
          source_snapshots_json = excluded.source_snapshots_json,
          research_json = excluded.research_json,
          editor_ranking_json = excluded.editor_ranking_json,
          article_json = excluded.article_json,
          fact_check_json = excluded.fact_check_json,
          seo_json = excluded.seo_json,
          editor_qa_json = excluded.editor_qa_json,
          human_notes = excluded.human_notes,
          scheduled_for = excluded.scheduled_for,
          published_at = excluded.published_at,
          retracted_reason = excluded.retracted_reason,
          events_json = excluded.events_json,
          updated_at = excluded.updated_at
      `)
      .run(
        story.id,
        story.clusterId ?? null,
        story.topicTitle,
        story.niche,
        story.region,
        story.category,
        story.status,
        story.revisionCount,
        story.maxRevisions,
        story.newsworthinessScore,
        story.customAngle ?? "",
        JSON.stringify(story.sourceArticleIds),
        JSON.stringify(story.sourceSnapshots),
        story.research ? JSON.stringify(story.research) : null,
        story.editorRanking ? JSON.stringify(story.editorRanking) : null,
        story.article ? JSON.stringify(story.article) : null,
        story.factCheck ? JSON.stringify(story.factCheck) : null,
        story.seo ? JSON.stringify(story.seo) : null,
        story.editorQa ? JSON.stringify(story.editorQa) : null,
        story.humanNotes ?? "",
        story.scheduledFor ?? null,
        story.publishedAt ?? null,
        story.retractedReason ?? null,
        JSON.stringify(story.events ?? []),
        story.createdAt,
        story.updatedAt
      );

    // Sync research brief & fact check snapshots into normalized tables.
    if (story.research) {
      this.sqlite
        .prepare(`
          INSERT INTO research_briefs (story_id, cluster_id, event_type, brief_json, model_version, created_at, updated_at)
          VALUES (?, ?, ?, ?, 'local-v2', ?, ?)
          ON CONFLICT(story_id) DO UPDATE SET
            brief_json = excluded.brief_json,
            event_type = excluded.event_type,
            updated_at = excluded.updated_at
        `)
        .run(
          story.id,
          story.clusterId ?? null,
          story.category,
          JSON.stringify(story.research),
          story.createdAt,
          story.updatedAt
        );
    }

    if (story.factCheck) {
      const fcId = `fc-${story.id}-${story.revisionCount}`;
      this.sqlite
        .prepare(`
          INSERT INTO fact_checks (
            id, story_id, overall_assessment, supported_count, unverified_count,
            overlap_warnings_json, result_json, model_version, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, 'local-v2', ?)
          ON CONFLICT(id) DO UPDATE SET
            overall_assessment = excluded.overall_assessment,
            supported_count = excluded.supported_count,
            unverified_count = excluded.unverified_count,
            overlap_warnings_json = excluded.overlap_warnings_json,
            result_json = excluded.result_json
        `)
        .run(
          fcId,
          story.id,
          story.factCheck.overallAssessment,
          story.factCheck.supportedCount,
          story.factCheck.unverifiedCount,
          JSON.stringify(story.factCheck.overlapWarnings ?? []),
          JSON.stringify(story.factCheck),
          story.updatedAt
        );
    }

    const evtStmt = this.sqlite.prepare(`
      INSERT OR IGNORE INTO editorial_events (id, story_id, event_type, actor, summary, note, timestamp)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `);
    for (const ev of story.events ?? []) {
      evtStmt.run(ev.id, story.id, ev.type, ev.actor, ev.summary, ev.note ?? "", ev.timestamp);
    }
  }

  private loadAllArticles(limit = MAX_STORED_ARTICLES): Article[] {
    const rows = this.sqlite
      .prepare(
        "SELECT * FROM articles ORDER BY COALESCE(published_at, fetched_at) DESC LIMIT ?"
      )
      .all(limit) as Array<Record<string, unknown>>;
    return rows.map((r) => this.mapArticleRow(r));
  }

  public isSqliteHealthy(): boolean {
    try {
      const r = this.sqlite.prepare("SELECT 1 as ok").get() as { ok: number } | undefined;
      return r?.ok === 1;
    } catch {
      return false;
    }
  }

  public getSqlitePath(): string {
    return SQLITE_DB_FILE;
  }

  public enqueueProcessingJob(jobType: string, targetId: string, payload: Record<string, unknown> = {}): void {
    const now = new Date().toISOString();
    const id = crypto.createHash("sha1").update(`${jobType}:${targetId}`).digest("hex").slice(0, 14);
    this.sqlite
      .prepare(`
        INSERT OR IGNORE INTO processing_jobs (
          id, job_type, target_id, status, attempts, max_attempts, payload_json, created_at, updated_at
        ) VALUES (?, ?, ?, 'pending', 0, 3, ?, ?, ?)
      `)
      .run(id, jobType, targetId, JSON.stringify(payload), now, now);
  }

  public getJobQueueSummary(): JobQueueSummary {
    const rows = this.sqlite
      .prepare("SELECT status, COUNT(*) as cnt FROM processing_jobs GROUP BY status")
      .all() as Array<{ status: string; cnt: number }>;
    const summary: JobQueueSummary = {
      pending: 0,
      processing: 0,
      completed: 0,
      failed: 0,
      retryScheduled: 0,
    };
    for (const r of rows) {
      if (r.status === "pending") summary.pending = Number(r.cnt);
      else if (r.status === "processing") summary.processing = Number(r.cnt);
      else if (r.status === "completed") summary.completed = Number(r.cnt);
      else if (r.status === "failed") summary.failed = Number(r.cnt);
      else if (r.status === "retry_scheduled") summary.retryScheduled = Number(r.cnt);
    }
    return summary;
  }

  public rebuildClusters(): void {
    const articles = this.loadAllArticles(MAX_STORED_ARTICLES);
    const briefRows = this.sqlite
      .prepare("SELECT id, cluster_id FROM stories WHERE cluster_id IS NOT NULL")
      .all() as Array<{ id: string; cluster_id: string }>;
    const briefMap = new Map<string, string>();
    for (const r of briefRows) {
      if (r.cluster_id) briefMap.set(r.cluster_id, r.id);
    }
    const clusters = buildStoryClusters(articles, briefMap);

    this.sqlite.exec("BEGIN IMMEDIATE TRANSACTION");
    try {
      this.sqlite.exec("DELETE FROM clusters");
      const insertCluster = this.sqlite.prepare(`
        INSERT INTO clusters (
          id, lead_title, lead_article_id, niche, region, category,
          article_ids_json, source_count, unique_publishers_json, entities_json,
          latest_at, newsworthiness_score, briefed_story_id, event_type
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      const updateArtCluster = this.sqlite.prepare("UPDATE articles SET cluster_id = ? WHERE id = ?");
      for (const c of clusters) {
        insertCluster.run(
          c.id,
          c.leadTitle,
          c.leadArticleId,
          c.niche,
          c.region,
          c.category,
          JSON.stringify(c.articleIds),
          c.sourceCount,
          JSON.stringify(c.uniquePublishers),
          JSON.stringify(c.entities),
          c.latestAt,
          c.newsworthinessScore,
          c.briefedStoryId ?? null,
          c.category
        );
        for (const aid of c.articleIds) {
          updateArtCluster.run(c.id, aid);
        }
      }
      this.sqlite.exec("COMMIT");
    } catch (err) {
      this.sqlite.exec("ROLLBACK");
      console.error("[NewsroomStore] Failed to rebuild clusters:", err);
    }
  }

  public setFetching(value: boolean): void {
    this.isFetching = value;
  }

  public getIsFetching(): boolean {
    return this.isFetching;
  }

  public setNextScheduledFetchAt(iso: string | null): void {
    this.nextScheduledFetchAt = iso;
  }

  public createArticleId(canonicalUrl: string, title: string): string {
    const normalized = `${canonicalUrl}|${title.trim().toLowerCase()}`;
    return crypto.createHash("sha256").update(normalized).digest("hex").slice(0, 16);
  }

  public addArticles(candidates: Article[]): { newCount: number; duplicateCount: number } {
    let newCount = 0;
    let duplicateCount = 0;

    const artStmt = this.sqlite.prepare(`
      INSERT OR IGNORE INTO articles (
        id, title, url, canonical_url, source, feed_id, niche, region, category,
        authority_score, published_at, fetched_at, summary, cleaned_text,
        snapshot_hash, entities_json, cluster_id, language, processing_status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'en', 'pending')
    `);
    const ftsStmt = this.sqlite.prepare(`
      INSERT INTO articles_fts (id, title, summary, source, entities)
      VALUES (?, ?, ?, ?, ?)
    `);

    this.sqlite.exec("BEGIN IMMEDIATE TRANSACTION");
    try {
      for (const item of candidates) {
        const info = artStmt.run(
          item.id,
          item.title,
          item.url,
          item.canonicalUrl,
          item.source,
          item.feedId,
          item.niche,
          item.region,
          item.category,
          item.authorityScore,
          item.publishedAt ?? null,
          item.fetchedAt,
          item.summary,
          `${item.title}. ${item.summary}`.trim(),
          item.snapshotHash,
          JSON.stringify(item.entities),
          item.clusterId
        );
        if (Number(info.changes) > 0) {
          newCount += 1;
          ftsStmt.run(item.id, item.title, item.summary, item.source, item.entities.join(" "));
          this.enqueueProcessingJob("nlp_enrich", item.id, {
            title: item.title,
            niche: item.niche,
            region: item.region,
          });
        } else {
          duplicateCount += 1;
        }
      }

      // Trim beyond MAX_STORED_ARTICLES.
      if (newCount > 0) {
        this.sqlite
          .prepare(`
            DELETE FROM articles WHERE id IN (
              SELECT id FROM articles
              ORDER BY COALESCE(published_at, fetched_at) DESC
              LIMIT -1 OFFSET ?
            )
          `)
          .run(MAX_STORED_ARTICLES);
      }
      this.sqlite.exec("COMMIT");
    } catch (err) {
      this.sqlite.exec("ROLLBACK");
      throw err;
    }

    if (newCount > 0) {
      this.rebuildClusters();
    }
    return { newCount, duplicateCount };
  }

  public recordFeedResult(
    feedId: string,
    result: { ok: boolean; itemCount: number; newCount: number; error: string | null; checkedAt: string }
  ): void {
    const existing = this.sqlite
      .prepare("SELECT consecutive_errors, total_collected FROM feeds WHERE id = ?")
      .get(feedId) as { consecutive_errors: number; total_collected: number } | undefined;
    if (!existing) return;

    if (result.ok) {
      const total = Number(existing.total_collected) + Math.max(0, result.newCount);
      this.sqlite
        .prepare(`
          UPDATE feeds SET
            last_checked_at = ?, last_status = 'ok', last_item_count = ?,
            last_new_count = ?, last_error = NULL, consecutive_errors = 0,
            cooldown_until = NULL, total_collected = ?
          WHERE id = ?
        `)
        .run(result.checkedAt, result.itemCount, result.newCount, total, feedId);
    } else {
      const consecutive = Number(existing.consecutive_errors) + 1;
      const status = consecutive >= CIRCUIT_BREAKER_THRESHOLD ? "cooldown" : "error";
      const cooldown =
        status === "cooldown"
          ? new Date(Date.now() + CIRCUIT_BREAKER_COOLDOWN_MS).toISOString()
          : null;
      this.sqlite
        .prepare(`
          UPDATE feeds SET
            last_checked_at = ?, last_status = ?, last_item_count = ?,
            last_new_count = ?, last_error = ?, consecutive_errors = ?, cooldown_until = ?
          WHERE id = ?
        `)
        .run(
          result.checkedAt,
          status,
          result.itemCount,
          result.newCount,
          result.error ? result.error.slice(0, 220) : "Feed request failed",
          consecutive,
          cooldown,
          feedId
        );
    }
  }

  public recordFetchLog(log: FetchLog): void {
    this.sqlite
      .prepare(`
        INSERT OR REPLACE INTO fetch_logs (
          id, started_at, completed_at, trigger_type, new_count,
          duplicate_count, error_count, skipped_count, duration_ms
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .run(
        log.id,
        log.startedAt,
        log.completedAt,
        log.trigger,
        log.newCount,
        log.duplicateCount,
        log.errorCount,
        log.skippedCount,
        log.durationMs
      );
    this.sqlite
      .prepare(
        "DELETE FROM fetch_logs WHERE id NOT IN (SELECT id FROM fetch_logs ORDER BY completed_at DESC LIMIT ?)"
      )
      .run(MAX_FETCH_LOGS);
    this.lastFetchAt = log.completedAt;
    this.sqlite
      .prepare(
        "INSERT INTO metadata (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value"
      )
      .run("last_fetch_at", log.completedAt);
  }

  public recordAgentLog(log: AgentExecutionLog): void {
    this.sqlite
      .prepare(`
        INSERT OR REPLACE INTO model_runs (
          id, agent_id, agent_name, story_id, model, provider, prompt_version,
          duration_ms, input_tokens, output_tokens, estimated_cost_usd,
          cache_hit, fallback_used, status, note, error_message, executed_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .run(
        log.id,
        log.agentId,
        log.agentName,
        log.storyId,
        log.model,
        log.provider ?? "deterministic",
        log.promptVersion,
        log.durationMs,
        log.inputTokens ?? 0,
        log.outputTokens ?? 0,
        log.estimatedCostUsd ?? 0,
        log.cacheHit ? 1 : 0,
        log.fallbackUsed ? 1 : 0,
        log.status,
        log.note,
        log.errorMessage ?? null,
        log.executedAt
      );
    this.sqlite
      .prepare(
        "DELETE FROM model_runs WHERE id NOT IN (SELECT id FROM model_runs ORDER BY executed_at DESC LIMIT ?)"
      )
      .run(MAX_AGENT_LOGS);
  }

  private getCompletedSourceRefs(): { articleIds: Set<string>; clusterIds: Set<string> } {
    const articleIds = new Set<string>();
    const clusterIds = new Set<string>();
    const rows = this.sqlite
      .prepare(
        `SELECT cluster_id, source_article_ids_json
         FROM stories
         WHERE status IN ('approved', 'scheduled', 'published', 'updated')`
      )
      .all() as Array<{ cluster_id: string | null; source_article_ids_json: string | null }>;

    for (const row of rows) {
      if (row.cluster_id) clusterIds.add(String(row.cluster_id));
      const ids = safeJsonParse<string[]>(row.source_article_ids_json ?? "[]", []);
      for (const id of ids) {
        if (id) articleIds.add(String(id));
      }
    }
    return { articleIds, clusterIds };
  }

  public getArticles(filters?: {
    niche?: Niche | "All";
    region?: Region | "All";
    category?: Category | "All";
    search?: string;
    limit?: number;
    excludeCompleted?: boolean;
  }): Article[] {
    const clauses: string[] = [];
    const params: Array<string | number> = [];

    if (filters?.niche && filters.niche !== "All") {
      clauses.push("niche = ?");
      params.push(filters.niche);
    }
    if (filters?.region && filters.region !== "All") {
      clauses.push("region = ?");
      params.push(filters.region);
    }
    if (filters?.category && filters.category !== "All") {
      clauses.push("category = ?");
      params.push(filters.category);
    }
    if (filters?.search && filters.search.trim().length > 0) {
      const q = `%${filters.search.trim().toLowerCase()}%`;
      clauses.push(
        "(LOWER(title) LIKE ? OR LOWER(summary) LIKE ? OR LOWER(source) LIKE ? OR LOWER(entities_json) LIKE ?)"
      );
      params.push(q, q, q, q);
    }

    const where = clauses.length > 0 ? `WHERE ${clauses.join(" AND ")}` : "";
    const limit = Math.min(Math.max(filters?.limit ?? 240, 1), 500);
    const completed = filters?.excludeCompleted ? this.getCompletedSourceRefs() : null;
    const fetchLimit = completed ? limit + completed.articleIds.size : limit;
    params.push(fetchLimit);

    const rows = this.sqlite
      .prepare(
        `SELECT * FROM articles ${where} ORDER BY COALESCE(published_at, fetched_at) DESC LIMIT ?`
      )
      .all(...params) as Array<Record<string, unknown>>;
    const mapped = rows.map((r) => this.mapArticleRow(r));
    if (!completed || completed.articleIds.size === 0) return mapped.slice(0, limit);
    return mapped.filter((a) => !completed.articleIds.has(a.id)).slice(0, limit);
  }

  public getClusters(filters?: {
    niche?: Niche | "All";
    region?: Region | "All";
    category?: Category | "All";
    search?: string;
    limit?: number;
    excludeCompleted?: boolean;
  }): StoryCluster[] {
    const clauses: string[] = [];
    const params: Array<string | number> = [];

    if (filters?.niche && filters.niche !== "All") {
      clauses.push("niche = ?");
      params.push(filters.niche);
    }
    if (filters?.region && filters.region !== "All") {
      clauses.push("region = ?");
      params.push(filters.region);
    }
    if (filters?.category && filters.category !== "All") {
      clauses.push("category = ?");
      params.push(filters.category);
    }
    if (filters?.search && filters.search.trim().length > 0) {
      const q = `%${filters.search.trim().toLowerCase()}%`;
      clauses.push(
        "(LOWER(lead_title) LIKE ? OR LOWER(unique_publishers_json) LIKE ? OR LOWER(entities_json) LIKE ?)"
      );
      params.push(q, q, q);
    }

    const where = clauses.length > 0 ? `WHERE ${clauses.join(" AND ")}` : "";
    const limit = Math.min(Math.max(filters?.limit ?? 60, 1), 150);
    const completed = filters?.excludeCompleted ? this.getCompletedSourceRefs() : null;
    const fetchLimit = completed
      ? limit + completed.clusterIds.size + completed.articleIds.size
      : limit;
    params.push(fetchLimit);

    const rows = this.sqlite
      .prepare(
        `SELECT * FROM clusters ${where} ORDER BY newsworthiness_score DESC, latest_at DESC LIMIT ?`
      )
      .all(...params) as Array<Record<string, unknown>>;

    const mapped = rows.map((r) => ({
      id: String(r.id),
      leadTitle: String(r.lead_title),
      leadArticleId: String(r.lead_article_id),
      niche: r.niche as Niche,
      region: r.region as Region,
      category: r.category as Category,
      articleIds: safeJsonParse<string[]>(r.article_ids_json as string, []),
      sourceCount: Number(r.source_count ?? 1),
      uniquePublishers: safeJsonParse<string[]>(r.unique_publishers_json as string, []),
      entities: safeJsonParse<string[]>(r.entities_json as string, []),
      latestAt: String(r.latest_at),
      newsworthinessScore: Number(r.newsworthiness_score ?? 50),
      briefedStoryId: r.briefed_story_id ? String(r.briefed_story_id) : null,
    }));

    if (!completed || (completed.clusterIds.size === 0 && completed.articleIds.size === 0)) {
      return mapped.slice(0, limit);
    }

    return mapped
      .filter((c) => {
        if (completed.clusterIds.has(c.id)) return false;
        if (completed.articleIds.has(c.leadArticleId)) return false;
        if (c.articleIds.length > 0 && c.articleIds.every((id) => completed.articleIds.has(id))) {
          return false;
        }
        return true;
      })
      .slice(0, limit);
  }

  public getClusterById(clusterId: string): StoryCluster | undefined {
    const r = this.sqlite
      .prepare("SELECT * FROM clusters WHERE id = ?")
      .get(clusterId) as Record<string, unknown> | undefined;
    if (!r) return undefined;
    return {
      id: String(r.id),
      leadTitle: String(r.lead_title),
      leadArticleId: String(r.lead_article_id),
      niche: r.niche as Niche,
      region: r.region as Region,
      category: r.category as Category,
      articleIds: safeJsonParse<string[]>(r.article_ids_json as string, []),
      sourceCount: Number(r.source_count ?? 1),
      uniquePublishers: safeJsonParse<string[]>(r.unique_publishers_json as string, []),
      entities: safeJsonParse<string[]>(r.entities_json as string, []),
      latestAt: String(r.latest_at),
      newsworthinessScore: Number(r.newsworthiness_score ?? 50),
      briefedStoryId: r.briefed_story_id ? String(r.briefed_story_id) : null,
    };
  }

  public getArticlesByIds(ids: string[]): Article[] {
    if (ids.length === 0) return [];
    const placeholders = ids.map(() => "?").join(",");
    const rows = this.sqlite
      .prepare(`SELECT * FROM articles WHERE id IN (${placeholders})`)
      .all(...ids) as Array<Record<string, unknown>>;
    const byId = new Map(rows.map((r) => [String(r.id), this.mapArticleRow(r)]));
    return ids.map((id) => byId.get(id)).filter((a): a is Article => Boolean(a));
  }

  public getFeedStatuses(): FeedStatus[] {
    const rows = this.sqlite.prepare("SELECT * FROM feeds").all() as Array<Record<string, unknown>>;
    const byId = new Map<string, FeedStatus>();
    for (const r of rows) {
      byId.set(String(r.id), {
        id: String(r.id),
        name: String(r.name),
        url: String(r.url),
        niche: r.niche as Niche,
        region: r.region as Region,
        authorityScore: Number(r.authority_score),
        description: String(r.description),
        lastCheckedAt: r.last_checked_at ? String(r.last_checked_at) : null,
        lastStatus: (r.last_status as FeedStatus["lastStatus"]) ?? "pending",
        lastItemCount: Number(r.last_item_count ?? 0),
        lastNewCount: Number(r.last_new_count ?? 0),
        lastError: r.last_error ? String(r.last_error) : null,
        consecutiveErrors: Number(r.consecutive_errors ?? 0),
        cooldownUntil: r.cooldown_until ? String(r.cooldown_until) : null,
        totalCollected: Number(r.total_collected ?? 0),
      });
    }
    const defaults = createInitialFeedStatuses();
    return FEEDS.map((f) => byId.get(f.id) ?? defaults[f.id]);
  }

  public getFetchLogs(limit = 20): FetchLog[] {
    const rows = this.sqlite
      .prepare("SELECT * FROM fetch_logs ORDER BY completed_at DESC LIMIT ?")
      .all(limit) as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      id: String(r.id),
      startedAt: String(r.started_at),
      completedAt: String(r.completed_at),
      trigger: r.trigger_type as FetchLog["trigger"],
      newCount: Number(r.new_count ?? 0),
      duplicateCount: Number(r.duplicate_count ?? 0),
      errorCount: Number(r.error_count ?? 0),
      skippedCount: Number(r.skipped_count ?? 0),
      durationMs: Number(r.duration_ms ?? 0),
    }));
  }

  public getAgentLogs(limit = 40): AgentExecutionLog[] {
    const rows = this.sqlite
      .prepare("SELECT * FROM model_runs ORDER BY executed_at DESC LIMIT ?")
      .all(limit) as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      id: String(r.id),
      agentId: String(r.agent_id),
      agentName: String(r.agent_name),
      storyId: String(r.story_id),
      model: String(r.model),
      provider: (r.provider as ExecutionProvider) ?? "deterministic",
      promptVersion: String(r.prompt_version),
      durationMs: Number(r.duration_ms ?? 0),
      inputTokens: Number(r.input_tokens ?? 0),
      outputTokens: Number(r.output_tokens ?? 0),
      estimatedCostUsd: Number(r.estimated_cost_usd ?? 0),
      cacheHit: Boolean(r.cache_hit),
      fallbackUsed: Boolean(r.fallback_used),
      status: (r.status === "ok" ? "ok" : "error") as "ok" | "error",
      note: String(r.note ?? ""),
      errorMessage: r.error_message ? String(r.error_message) : null,
      executedAt: String(r.executed_at),
    }));
  }

  public getStories(): StoryRecord[] {
    const rows = this.sqlite
      .prepare("SELECT * FROM stories ORDER BY updated_at DESC")
      .all() as Array<Record<string, unknown>>;
    return rows.map((r) => this.mapStoryRow(r));
  }

  public getPublishedStories(): StoryRecord[] {
    const rows = this.sqlite
      .prepare(
        "SELECT * FROM stories WHERE status IN ('published', 'updated') ORDER BY COALESCE(published_at, updated_at) DESC"
      )
      .all() as Array<Record<string, unknown>>;
    return rows.map((r) => this.mapStoryRow(r));
  }

  public getStoryById(id: string): StoryRecord | undefined {
    const r = this.sqlite
      .prepare("SELECT * FROM stories WHERE id = ?")
      .get(id) as Record<string, unknown> | undefined;
    return r ? this.mapStoryRow(r) : undefined;
  }

  public saveStory(story: StoryRecord): StoryRecord {
    this.sqlite.exec("BEGIN IMMEDIATE TRANSACTION");
    try {
      this.writeStoryRow(story);
      this.sqlite.exec("COMMIT");
    } catch (err) {
      this.sqlite.exec("ROLLBACK");
      throw err;
    }
    this.rebuildClusters();
    return story;
  }

  public appendStoryEvent(
    story: StoryRecord,
    event: Omit<PublishingEvent, "id" | "timestamp">
  ): void {
    story.events.unshift({
      id: crypto.randomUUID().slice(0, 8),
      timestamp: new Date().toISOString(),
      ...event,
    });
  }

  public deleteStory(id: string): boolean {
    const info = this.sqlite.prepare("DELETE FROM stories WHERE id = ?").run(id);
    if (Number(info.changes) > 0) {
      this.sqlite.prepare("DELETE FROM editorial_events WHERE story_id = ?").run(id);
      this.sqlite.prepare("DELETE FROM research_briefs WHERE story_id = ?").run(id);
      this.sqlite.prepare("DELETE FROM fact_checks WHERE story_id = ?").run(id);
      this.rebuildClusters();
      return true;
    }
    return false;
  }

  public getStats(): NewsroomStats {
    const totalArticles = Number(
      (this.sqlite.prepare("SELECT COUNT(*) as c FROM articles").get() as { c: number }).c
    );
    const totalClusters = Number(
      (this.sqlite.prepare("SELECT COUNT(*) as c FROM clusters").get() as { c: number }).c
    );
    const cutoff = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    const last24Hours = Number(
      (
        this.sqlite
          .prepare("SELECT COUNT(*) as c FROM articles WHERE COALESCE(published_at, fetched_at) >= ?")
          .get(cutoff) as { c: number }
      ).c
    );

    const nicheRows = this.sqlite
      .prepare("SELECT niche, COUNT(*) as c FROM articles GROUP BY niche")
      .all() as Array<{ niche: string; c: number }>;
    let financeCount = 0;
    let techCount = 0;
    let businessCount = 0;
    for (const r of nicheRows) {
      if (r.niche === "Finance") financeCount = Number(r.c);
      else if (r.niche === "Technology") techCount = Number(r.c);
      else businessCount += Number(r.c);
    }

    const feeds = this.getFeedStatuses();
    const healthyFeeds = feeds.filter((f) => f.lastStatus === "ok").length;

    const storiesCount = Number(
      (this.sqlite.prepare("SELECT COUNT(*) as c FROM stories").get() as { c: number }).c
    );
    const publishedCount = Number(
      (
        this.sqlite
          .prepare("SELECT COUNT(*) as c FROM stories WHERE status IN ('published', 'updated')")
          .get() as { c: number }
      ).c
    );
    const humanReviewCount = Number(
      (
        this.sqlite
          .prepare(
            "SELECT COUNT(*) as c FROM stories WHERE status IN ('human_review', 'revision_requested')"
          )
          .get() as { c: number }
      ).c
    );

    return {
      totalArticles,
      totalClusters,
      last24Hours,
      financeCount,
      techCount,
      businessCount,
      feedsConfigured: feeds.length,
      healthyFeeds,
      storiesCount,
      publishedCount,
      humanReviewCount,
      lastFetchAt: this.lastFetchAt,
      nextScheduledFetchAt: this.nextScheduledFetchAt,
      intervalMinutes: FETCH_INTERVAL_MINUTES,
      isFetching: this.isFetching,
    };
  }

  public getCachedAiResult<T>(
    key: string,
    ttlMs: number
  ): { value: T; model: string; inputTokens: number; outputTokens: number } | null {
    const entry = this.aiCache.get(key);
    if (!entry) return null;
    const ageMs = Date.now() - new Date(entry.createdAt).getTime();
    if (Number.isNaN(ageMs) || ageMs > ttlMs) {
      this.aiCache.delete(key);
      return null;
    }
    return {
      value: entry.value as T,
      model: entry.model,
      inputTokens: entry.inputTokens,
      outputTokens: entry.outputTokens,
    };
  }

  public setCachedAiResult(
    key: string,
    entry: { value: unknown; model: string; inputTokens: number; outputTokens: number }
  ): void {
    this.aiCache.set(key, {
      ...entry,
      createdAt: new Date().toISOString(),
    });
    if (this.aiCache.size > MAX_AI_CACHE_ENTRIES) {
      const oldestKey = this.aiCache.keys().next().value;
      if (oldestKey) this.aiCache.delete(oldestKey);
    }
  }

  public getAiMonitoringSummary(): AiMonitoringSummary {
    const todayUtc = new Date().toISOString().slice(0, 10);
    const logs = this.getAgentLogs(MAX_AGENT_LOGS);
    let geminiRequestsToday = 0;
    let geminiCostTodayUsd = 0;
    let localRequestsToday = 0;
    let deterministicRequestsToday = 0;
    let cacheHitsToday = 0;
    let fallbackCountToday = 0;
    let totalInputTokens = 0;
    let totalOutputTokens = 0;
    let estimatedTotalCostUsd = 0;
    let successCount = 0;
    let errorCount = 0;

    const latencyMap = new Map<
      string,
      { model: string; provider: ExecutionProvider; runs: number; totalMs: number; errorCount: number }
    >();

    for (const log of logs) {
      const provider: ExecutionProvider =
        log.provider ?? (log.model === "deterministic" ? "deterministic" : "gemini");
      const isToday = log.executedAt.slice(0, 10) === todayUtc;
      const isCloudBillable = provider === "gemini" && !log.cacheHit;

      if (log.status === "ok") successCount += 1;
      else errorCount += 1;

      totalInputTokens += log.inputTokens ?? 0;
      totalOutputTokens += log.outputTokens ?? 0;
      estimatedTotalCostUsd += log.estimatedCostUsd ?? 0;

      if (isToday) {
        if (log.cacheHit) cacheHitsToday += 1;
        if (log.fallbackUsed) fallbackCountToday += 1;
        if (isCloudBillable) {
          geminiRequestsToday += 1;
          geminiCostTodayUsd += log.estimatedCostUsd ?? 0;
        } else if (
          provider === "local_ollama" ||
          provider === "local_transformers" ||
          provider === "local_fastapi"
        ) {
          localRequestsToday += 1;
        } else {
          deterministicRequestsToday += 1;
        }
      }

      const key = `${provider}:${log.model}`;
      const existing = latencyMap.get(key) ?? {
        model: log.model,
        provider,
        runs: 0,
        totalMs: 0,
        errorCount: 0,
      };
      existing.runs += 1;
      existing.totalMs += log.durationMs;
      if (log.status === "error") existing.errorCount += 1;
      latencyMap.set(key, existing);
    }

    const totalToday = geminiRequestsToday + localRequestsToday + deterministicRequestsToday;
    const localPlusDetToday = localRequestsToday + deterministicRequestsToday;
    const localVsCloudPercent =
      totalToday > 0 ? Math.round((localPlusDetToday / totalToday) * 100) : 100;

    const avgLatencyByModel: ModelLatencySummary[] = Array.from(latencyMap.values())
      .map((entry) => ({
        model: entry.model,
        provider: entry.provider,
        runs: entry.runs,
        avgDurationMs: entry.runs > 0 ? Math.round(entry.totalMs / entry.runs) : 0,
        errorCount: entry.errorCount,
      }))
      .sort((a, b) => b.runs - a.runs);

    return {
      dailyBudgetUsd: GEMINI_DAILY_BUDGET_USD,
      dailyRequestCap: GEMINI_MAX_REQUESTS_PER_DAY,
      geminiRequestsToday,
      geminiCostTodayUsd: Number(geminiCostTodayUsd.toFixed(6)),
      localRequestsToday,
      deterministicRequestsToday,
      cacheHitsToday,
      fallbackCountToday,
      totalInputTokens,
      totalOutputTokens,
      estimatedTotalCostUsd: Number(estimatedTotalCostUsd.toFixed(6)),
      successCount,
      errorCount,
      localVsCloudPercent,
      budgetExhausted: false,
      avgLatencyByModel,
    };
  }

  public getAgents() {
    return AGENT_REGISTRY;
  }
}

export const store = new NewsroomStore();
