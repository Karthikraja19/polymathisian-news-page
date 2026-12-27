import fs from "fs";
import path from "path";
import crypto from "crypto";
import type {
  AgentExecutionLog,
  AiMonitoringSummary,
  Article,
  Category,
  ExecutionProvider,
  FeedStatus,
  FetchLog,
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
} from "./config.ts";
import { buildStoryClusters, canonicalizeUrl, computeSnapshotHash, extractEntities } from "./clustering.ts";

interface AiCacheEntry {
  value: unknown;
  model: string;
  inputTokens: number;
  outputTokens: number;
  createdAt: string;
}

interface PersistedDatabase {
  articles: Article[];
  clusters: StoryCluster[];
  feeds: Record<string, FeedStatus>;
  logs: FetchLog[];
  stories: StoryRecord[];
  agentLogs: AgentExecutionLog[];
  aiCache?: Record<string, AiCacheEntry>;
  lastFetchAt: string | null;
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
  private db: PersistedDatabase;
  private isFetching = false;
  private nextScheduledFetchAt: string | null = null;

  constructor() {
    this.db = {
      articles: [],
      clusters: [],
      feeds: createInitialFeedStatuses(),
      logs: [],
      stories: [],
      agentLogs: [],
      aiCache: {},
      lastFetchAt: null,
    };
    this.load();
  }

  private ensureDir(): void {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
  }

  private migrateLegacyDrafts(legacyDrafts: Array<Record<string, unknown>>): StoryRecord[] {
    const out: StoryRecord[] = [];
    for (const d of legacyDrafts) {
      const id = typeof d.id === "string" ? d.id : crypto.randomUUID().slice(0, 12);
      const now = typeof d.updatedAt === "string" ? d.updatedAt : new Date().toISOString();
      const rawSources = Array.isArray(d.sourceArticles) ? (d.sourceArticles as Array<Record<string, unknown>>) : [];
      const humanDecision = typeof d.humanDecision === "string" ? d.humanDecision : "in_review";
      const mappedStatus: StoryStatus =
        humanDecision === "approved"
          ? "approved"
          : humanDecision === "rejected"
          ? "rejected"
          : humanDecision === "revision_requested"
          ? "revision_requested"
          : d.article
          ? "human_review"
          : "discovered";

      out.push({
        id,
        clusterId: null,
        topicTitle: typeof d.topicTitle === "string" ? d.topicTitle : "Migrated Finance Story",
        niche: "Finance",
        region: d.region === "India" ? "India" : "Global",
        category: (typeof d.category === "string" ? d.category : "Markets") as Category,
        status: mappedStatus,
        revisionCount: 0,
        maxRevisions: MAX_AUTO_REVISIONS,
        newsworthinessScore: 78,
        customAngle: typeof d.customAngle === "string" ? d.customAngle : "",
        sourceArticleIds: Array.isArray(d.sourceArticleIds) ? (d.sourceArticleIds as string[]) : [],
        sourceSnapshots: rawSources.map((s) => ({
          id: typeof s.id === "string" ? s.id : crypto.randomUUID().slice(0, 10),
          title: typeof s.title === "string" ? s.title : "",
          source: typeof s.source === "string" ? s.source : "",
          url: typeof s.url === "string" ? s.url : "",
          niche: "Finance",
          region: d.region === "India" ? "India" : "Global",
          publishedAt: typeof s.publishedAt === "string" ? s.publishedAt : null,
          fetchedAt: now,
          snapshotHash: computeSnapshotHash(
            typeof s.title === "string" ? s.title : "",
            typeof s.summary === "string" ? s.summary : "",
            canonicalizeUrl(typeof s.url === "string" ? s.url : "")
          ),
          authorityScore: 80,
          summary: typeof s.summary === "string" ? s.summary : "",
        })),
        humanNotes: typeof d.humanNotes === "string" ? d.humanNotes : "",
        scheduledFor: null,
        publishedAt: null,
        retractedReason: null,
        events: [
          {
            id: crypto.randomUUID().slice(0, 8),
            type: "created",
            actor: "system",
            summary: "Migrated from initial M1/M2 archive",
            note: "",
            timestamp: now,
          },
        ],
        createdAt: typeof d.createdAt === "string" ? d.createdAt : now,
        updatedAt: now,
      });
    }
    return out;
  }

  private load(): void {
    this.ensureDir();
    try {
      const targetFile = fs.existsSync(DB_FILE)
        ? DB_FILE
        : fs.existsSync(LEGACY_DB_FILE)
        ? LEGACY_DB_FILE
        : null;

      if (!targetFile) return;
      const raw = fs.readFileSync(targetFile, "utf-8");
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      const defaultFeeds = createInitialFeedStatuses();
      const mergedFeeds: Record<string, FeedStatus> = { ...defaultFeeds };

      if (parsed.feeds && typeof parsed.feeds === "object") {
        const oldFeeds = parsed.feeds as Record<string, Partial<FeedStatus>>;
        for (const feed of FEEDS) {
          if (oldFeeds[feed.id]) {
            mergedFeeds[feed.id] = {
              ...defaultFeeds[feed.id],
              ...oldFeeds[feed.id],
              name: feed.name,
              url: feed.url,
              niche: feed.niche,
              region: feed.region,
              authorityScore: feed.authorityScore,
              description: feed.description,
            };
          }
        }
      }

      const rawArticles = Array.isArray(parsed.articles)
        ? (parsed.articles as Array<Record<string, unknown>>)
        : [];
      const articles: Article[] = rawArticles.map((a) => {
        const title = typeof a.title === "string" ? a.title : "";
        const url = typeof a.url === "string" ? a.url : "";
        const summary = typeof a.summary === "string" ? a.summary : "";
        const canonical = typeof a.canonicalUrl === "string" ? a.canonicalUrl : canonicalizeUrl(url);
        return {
          id: typeof a.id === "string" ? a.id : this.createArticleId(canonical, title),
          title,
          url,
          canonicalUrl: canonical,
          source: typeof a.source === "string" ? a.source : "Unknown",
          feedId: typeof a.feedId === "string" ? a.feedId : "gnews-global-finance",
          niche: (a.niche === "Technology" || a.niche === "Business" ? a.niche : "Finance") as Niche,
          region: (a.region === "India" ? "India" : "Global") as Region,
          category: (typeof a.category === "string" ? a.category : "Markets") as Category,
          authorityScore: typeof a.authorityScore === "number" ? a.authorityScore : 78,
          publishedAt: typeof a.publishedAt === "string" ? a.publishedAt : null,
          fetchedAt: typeof a.fetchedAt === "string" ? a.fetchedAt : new Date().toISOString(),
          summary,
          snapshotHash:
            typeof a.snapshotHash === "string"
              ? a.snapshotHash
              : computeSnapshotHash(title, summary, canonical),
          entities: Array.isArray(a.entities)
            ? (a.entities as string[])
            : extractEntities(title, summary),
          clusterId: typeof a.clusterId === "string" ? a.clusterId : "",
        };
      });

      const stories = Array.isArray(parsed.stories)
        ? (parsed.stories as StoryRecord[])
        : Array.isArray(parsed.drafts)
        ? this.migrateLegacyDrafts(parsed.drafts as Array<Record<string, unknown>>)
        : [];

      const existingBriefMap = new Map<string, string>();
      for (const s of stories) {
        if (s.clusterId) existingBriefMap.set(s.clusterId, s.id);
      }

      this.db = {
        articles,
        clusters: buildStoryClusters(articles, existingBriefMap),
        feeds: mergedFeeds,
        logs: Array.isArray(parsed.logs) ? (parsed.logs as FetchLog[]) : [],
        stories,
        agentLogs: Array.isArray(parsed.agentLogs) ? (parsed.agentLogs as AgentExecutionLog[]) : [],
        aiCache:
          parsed.aiCache && typeof parsed.aiCache === "object"
            ? (parsed.aiCache as Record<string, AiCacheEntry>)
            : {},
        lastFetchAt: typeof parsed.lastFetchAt === "string" ? parsed.lastFetchAt : null,
      };

      if (targetFile === LEGACY_DB_FILE) {
        this.persist();
      }
    } catch (error) {
      console.error("[NewsroomStore] Failed to load database, initializing fresh store:", error);
    }
  }

  private persist(): void {
    this.ensureDir();
    const tmpFile = path.join(DATA_DIR, `.newsroom.${process.pid}.tmp`);
    fs.writeFileSync(tmpFile, JSON.stringify(this.db, null, 2), "utf-8");
    fs.renameSync(tmpFile, DB_FILE);
  }

  public rebuildClusters(): void {
    const briefMap = new Map<string, string>();
    for (const s of this.db.stories) {
      if (s.clusterId) briefMap.set(s.clusterId, s.id);
    }
    this.db.clusters = buildStoryClusters(this.db.articles, briefMap);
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
    const existingIds = new Set(this.db.articles.map((a) => a.id));
    const existingUrls = new Set(this.db.articles.map((a) => a.canonicalUrl));
    let newCount = 0;
    let duplicateCount = 0;

    for (const item of candidates) {
      if (existingIds.has(item.id) || existingUrls.has(item.canonicalUrl)) {
        duplicateCount += 1;
      } else {
        existingIds.add(item.id);
        existingUrls.add(item.canonicalUrl);
        this.db.articles.push(item);
        newCount += 1;
      }
    }

    if (newCount > 0) {
      this.db.articles.sort((a, b) => {
        const ta = new Date(a.publishedAt || a.fetchedAt).getTime();
        const tb = new Date(b.publishedAt || b.fetchedAt).getTime();
        return tb - ta;
      });
      if (this.db.articles.length > MAX_STORED_ARTICLES) {
        this.db.articles = this.db.articles.slice(0, MAX_STORED_ARTICLES);
      }
      this.rebuildClusters();
      this.persist();
    }

    return { newCount, duplicateCount };
  }

  public recordFeedResult(
    feedId: string,
    result: { ok: boolean; itemCount: number; newCount: number; error: string | null; checkedAt: string }
  ): void {
    const current = this.db.feeds[feedId];
    if (!current) return;
    current.lastCheckedAt = result.checkedAt;
    current.lastItemCount = result.itemCount;
    current.lastNewCount = result.newCount;

    if (result.ok) {
      current.lastStatus = "ok";
      current.lastError = null;
      current.consecutiveErrors = 0;
      current.cooldownUntil = null;
      if (result.newCount > 0) current.totalCollected += result.newCount;
    } else {
      current.consecutiveErrors += 1;
      current.lastError = result.error ? result.error.slice(0, 220) : "Feed request failed";
      if (current.consecutiveErrors >= CIRCUIT_BREAKER_THRESHOLD) {
        current.lastStatus = "cooldown";
        current.cooldownUntil = new Date(Date.now() + CIRCUIT_BREAKER_COOLDOWN_MS).toISOString();
      } else {
        current.lastStatus = "error";
      }
    }
    this.persist();
  }

  public recordFetchLog(log: FetchLog): void {
    this.db.logs.unshift(log);
    if (this.db.logs.length > MAX_FETCH_LOGS) {
      this.db.logs = this.db.logs.slice(0, MAX_FETCH_LOGS);
    }
    this.db.lastFetchAt = log.completedAt;
    this.persist();
  }

  public recordAgentLog(log: AgentExecutionLog): void {
    this.db.agentLogs.unshift(log);
    if (this.db.agentLogs.length > MAX_AGENT_LOGS) {
      this.db.agentLogs = this.db.agentLogs.slice(0, MAX_AGENT_LOGS);
    }
    this.persist();
  }

  public getArticles(filters?: {
    niche?: Niche | "All";
    region?: Region | "All";
    category?: Category | "All";
    search?: string;
    limit?: number;
  }): Article[] {
    let list = this.db.articles;
    if (filters?.niche && filters.niche !== "All") {
      list = list.filter((a) => a.niche === filters.niche);
    }
    if (filters?.region && filters.region !== "All") {
      list = list.filter((a) => a.region === filters.region);
    }
    if (filters?.category && filters.category !== "All") {
      list = list.filter((a) => a.category === filters.category);
    }
    if (filters?.search && filters.search.trim().length > 0) {
      const q = filters.search.trim().toLowerCase();
      list = list.filter(
        (a) =>
          a.title.toLowerCase().includes(q) ||
          a.summary.toLowerCase().includes(q) ||
          a.source.toLowerCase().includes(q) ||
          a.entities.some((e) => e.toLowerCase().includes(q))
      );
    }
    const limit = Math.min(Math.max(filters?.limit ?? 240, 1), 500);
    return list.slice(0, limit);
  }

  public getClusters(filters?: {
    niche?: Niche | "All";
    region?: Region | "All";
    category?: Category | "All";
    search?: string;
    limit?: number;
  }): StoryCluster[] {
    let list = this.db.clusters;
    if (filters?.niche && filters.niche !== "All") {
      list = list.filter((c) => c.niche === filters.niche);
    }
    if (filters?.region && filters.region !== "All") {
      list = list.filter((c) => c.region === filters.region);
    }
    if (filters?.category && filters.category !== "All") {
      list = list.filter((c) => c.category === filters.category);
    }
    if (filters?.search && filters.search.trim().length > 0) {
      const q = filters.search.trim().toLowerCase();
      list = list.filter(
        (c) =>
          c.leadTitle.toLowerCase().includes(q) ||
          c.uniquePublishers.some((p) => p.toLowerCase().includes(q)) ||
          c.entities.some((e) => e.toLowerCase().includes(q))
      );
    }
    const limit = Math.min(Math.max(filters?.limit ?? 60, 1), 150);
    return list.slice(0, limit);
  }

  public getClusterById(clusterId: string): StoryCluster | undefined {
    return this.db.clusters.find((c) => c.id === clusterId);
  }

  public getArticlesByIds(ids: string[]): Article[] {
    const set = new Set(ids);
    return this.db.articles.filter((a) => set.has(a.id));
  }

  public getFeedStatuses(): FeedStatus[] {
    return FEEDS.map((f) => this.db.feeds[f.id]);
  }

  public getFetchLogs(limit = 20): FetchLog[] {
    return this.db.logs.slice(0, limit);
  }

  public getAgentLogs(limit = 40): AgentExecutionLog[] {
    return this.db.agentLogs.slice(0, limit);
  }

  public getStories(): StoryRecord[] {
    return [...this.db.stories].sort(
      (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
    );
  }

  public getPublishedStories(): StoryRecord[] {
    return this.db.stories
      .filter((s) => s.status === "published" || s.status === "updated")
      .sort(
        (a, b) =>
          new Date(b.publishedAt || b.updatedAt).getTime() -
          new Date(a.publishedAt || a.updatedAt).getTime()
      );
  }

  public getStoryById(id: string): StoryRecord | undefined {
    return this.db.stories.find((s) => s.id === id);
  }

  public saveStory(story: StoryRecord): StoryRecord {
    const idx = this.db.stories.findIndex((s) => s.id === story.id);
    if (idx >= 0) {
      this.db.stories[idx] = story;
    } else {
      this.db.stories.unshift(story);
    }
    this.rebuildClusters();
    this.persist();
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
    const prev = this.db.stories.length;
    this.db.stories = this.db.stories.filter((s) => s.id !== id);
    if (this.db.stories.length !== prev) {
      this.rebuildClusters();
      this.persist();
      return true;
    }
    return false;
  }

  public getStats(): NewsroomStats {
    const now = Date.now();
    const dayMs = 24 * 60 * 60 * 1000;
    let last24Hours = 0;
    let financeCount = 0;
    let techCount = 0;
    let businessCount = 0;

    for (const a of this.db.articles) {
      if (a.niche === "Finance") financeCount += 1;
      else if (a.niche === "Technology") techCount += 1;
      else businessCount += 1;

      const ts = new Date(a.publishedAt || a.fetchedAt).getTime();
      if (!Number.isNaN(ts) && now - ts <= dayMs) last24Hours += 1;
    }

    const feeds = this.getFeedStatuses();
    const healthyFeeds = feeds.filter((f) => f.lastStatus === "ok").length;
    const publishedCount = this.db.stories.filter(
      (s) => s.status === "published" || s.status === "updated"
    ).length;
    const humanReviewCount = this.db.stories.filter(
      (s) => s.status === "human_review" || s.status === "revision_requested"
    ).length;

    return {
      totalArticles: this.db.articles.length,
      totalClusters: this.db.clusters.length,
      last24Hours,
      financeCount,
      techCount,
      businessCount,
      feedsConfigured: feeds.length,
      healthyFeeds,
      storiesCount: this.db.stories.length,
      publishedCount,
      humanReviewCount,
      lastFetchAt: this.db.lastFetchAt,
      nextScheduledFetchAt: this.nextScheduledFetchAt,
      intervalMinutes: FETCH_INTERVAL_MINUTES,
      isFetching: this.isFetching,
    };
  }

  public getCachedAiResult<T>(
    key: string,
    ttlMs: number
  ): { value: T; model: string; inputTokens: number; outputTokens: number } | null {
    const cache = this.db.aiCache;
    if (!cache || !cache[key]) return null;
    const entry = cache[key];
    const ageMs = Date.now() - new Date(entry.createdAt).getTime();
    if (Number.isNaN(ageMs) || ageMs > ttlMs) {
      delete cache[key];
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
    if (!this.db.aiCache) this.db.aiCache = {};
    this.db.aiCache[key] = {
      ...entry,
      createdAt: new Date().toISOString(),
    };

    const keys = Object.keys(this.db.aiCache);
    if (keys.length > MAX_AI_CACHE_ENTRIES) {
      keys
        .sort(
          (a, b) =>
            new Date(this.db.aiCache![a].createdAt).getTime() -
            new Date(this.db.aiCache![b].createdAt).getTime()
        )
        .slice(0, keys.length - MAX_AI_CACHE_ENTRIES)
        .forEach((k) => delete this.db.aiCache![k]);
    }
    this.persist();
  }

  public getAiMonitoringSummary(): AiMonitoringSummary {
    const todayUtc = new Date().toISOString().slice(0, 10);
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

    for (const log of this.db.agentLogs) {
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
        } else if (provider === "local_ollama" || provider === "local_transformers") {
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
      totalToday > 0 ? Math.round((localPlusDetToday / totalToday) * 100) : 0;

    const budgetExhausted =
      (GEMINI_MAX_REQUESTS_PER_DAY > 0 && geminiRequestsToday >= GEMINI_MAX_REQUESTS_PER_DAY) ||
      (GEMINI_DAILY_BUDGET_USD > 0 && geminiCostTodayUsd >= GEMINI_DAILY_BUDGET_USD);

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
      budgetExhausted,
      avgLatencyByModel,
    };
  }

  public getAgents() {
    return AGENT_REGISTRY;
  }
}

export const store = new NewsroomStore();
