import "dotenv/config";
import crypto from "crypto";
import fs from "fs";
import path from "path";
import express from "express";
import type {
  Category,
  Niche,
  Region,
  StoryRecord,
  StoryStatus,
} from "./src/lib/types.ts";
import { CATEGORIES, FETCH_INTERVAL_MINUTES, MAX_AUTO_REVISIONS, PROJECT_ROOT } from "./server/config.ts";
import { fetchAllFeeds } from "./server/rss.ts";
import { store } from "./server/store.ts";
import {
  getLocalServiceStatus,
  runAutonomousPipeline,
  runChiefEditorQaAgent,
  runChiefEditorRanking,
  runFactCheckerAgent,
  runJournalistAgent,
  runResearchAgent,
  runSeoAgent,
} from "./server/local-ai.ts";
import { attachSession, getClientIp, requireAdmin, requireCsrfGuard } from "./server/auth-middleware.ts";
import { registerAuthRoutes } from "./server/auth-routes.ts";
import { authStore } from "./server/auth-store.ts";

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === "production";

function parseAiError(err: unknown): { status: number; message: string } {
  let raw = "Unexpected AI service error.";
  if (err instanceof Error && err.message.trim()) {
    raw = err.message.trim();
  } else if (typeof err === "string" && err.trim()) {
    raw = err.trim();
  } else if (err && typeof err === "object") {
    const obj = err as Record<string, unknown>;
    const nestedMsg =
      obj.error && typeof obj.error === "object"
        ? (obj.error as Record<string, unknown>).message
        : undefined;
    if (typeof obj.message === "string" && obj.message.trim()) {
      raw = obj.message.trim();
    } else if (typeof nestedMsg === "string" && nestedMsg.trim()) {
      raw = nestedMsg.trim();
    }
  }
  return { status: 500, message: raw };
}

function createStoryFromSources(params: {
  articleIds: string[];
  clusterId?: string | null;
  topicTitle?: string;
  niche?: Niche;
  region?: Region;
  category?: Category;
  newsworthinessScore?: number;
  customAngle?: string;
}): StoryRecord {
  const selected = store.getArticlesByIds(params.articleIds);
  if (selected.length === 0) {
    throw new Error("Select at least one source article to open a story dossier.");
  }

  const now = new Date().toISOString();
  const lead = selected[0];
  const validNiche: Niche =
    params.niche === "Technology" || params.niche === "Business" || params.niche === "Finance"
      ? params.niche
      : lead.niche;
  const validRegion: Region =
    params.region === "India" || params.region === "Global" ? params.region : lead.region;
  const validCategory: Category =
    params.category && CATEGORIES.includes(params.category) ? params.category : lead.category;

  const story: StoryRecord = {
    id: crypto.randomUUID().slice(0, 12),
    clusterId: params.clusterId ?? lead.clusterId ?? null,
    topicTitle: (params.topicTitle?.trim() || lead.title).slice(0, 220),
    niche: validNiche,
    region: validRegion,
    category: validCategory,
    status: "clustered",
    revisionCount: 0,
    maxRevisions: MAX_AUTO_REVISIONS,
    newsworthinessScore: params.newsworthinessScore ?? lead.authorityScore,
    customAngle: (params.customAngle?.trim() || "").slice(0, 500),
    sourceArticleIds: selected.map((s) => s.id),
    sourceSnapshots: selected.map((s) => ({
      id: s.id,
      title: s.title,
      source: s.source,
      url: s.url,
      niche: s.niche,
      region: s.region,
      publishedAt: s.publishedAt,
      fetchedAt: s.fetchedAt,
      snapshotHash: s.snapshotHash,
      authorityScore: s.authorityScore,
      summary: s.summary,
    })),
    humanNotes: "",
    scheduledFor: null,
    publishedAt: null,
    retractedReason: null,
    events: [
      {
        id: crypto.randomUUID().slice(0, 8),
        type: "created",
        actor: "human_editor",
        summary: `Dossier opened with ${selected.length} source snapshot(s)`,
        note: "",
        timestamp: now,
      },
    ],
    createdAt: now,
    updatedAt: now,
  };

  store.saveStory(story);
  return story;
}

async function createServer() {
  const app = express();
  app.set("trust proxy", 1);
  app.use(express.json({ limit: "2mb" }));
  app.use(attachSession);
  app.use(requireCsrfGuard);

  // ── Authentication & Admin User Management API ────────────────────────
  registerAuthRoutes(app);

  // ── Public Reader Portal API ──────────────────────────────────────────

  app.get("/api/public/articles", (req, res) => {
    const niche = (req.query.niche as Niche | "All" | undefined) ?? "All";
    const search = typeof req.query.search === "string" ? req.query.search.trim().toLowerCase() : "";
    let list = store.getPublishedStories();
    if (niche !== "All") {
      list = list.filter((s) => s.niche === niche);
    }
    if (search) {
      list = list.filter(
        (s) =>
          (s.article?.headline || s.topicTitle).toLowerCase().includes(search) ||
          (s.article?.deck || "").toLowerCase().includes(search) ||
          s.sourceSnapshots.some((src) => src.source.toLowerCase().includes(search))
      );
    }
    res.json({ articles: list });
  });

  // ── Newsroom Wire, Clusters & Operations API ──────────────────────────

  app.get("/api/newsroom", requireAdmin, (req, res) => {
    const niche = (req.query.niche as Niche | "All" | undefined) ?? "All";
    const region = (req.query.region as Region | "All" | undefined) ?? "All";
    const category = (req.query.category as Category | "All" | undefined) ?? "All";
    const search = typeof req.query.search === "string" ? req.query.search : "";

    res.json({
      articles: store.getArticles({ niche, region, category, search, limit: 240, excludeCompleted: true }),
      clusters: store.getClusters({ niche, region, category, search, limit: 60, excludeCompleted: true }),
      feeds: store.getFeedStatuses(),
      logs: store.getFetchLogs(20),
      stats: store.getStats(),
      agents: store.getAgents(),
      agentLogs: store.getAgentLogs(40),
      aiMonitoring: store.getAiMonitoringSummary(),
    });
  });

  app.post("/api/feeds/fetch", requireAdmin, async (req, res) => {
    try {
      const force = Boolean((req.body as { force?: boolean } | undefined)?.force);
      const log = await fetchAllFeeds("manual", force);
      res.json({
        log,
        feeds: store.getFeedStatuses(),
        stats: store.getStats(),
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : "Manual fetch failed.";
      res.status(500).json({ error: message });
    }
  });

  // ── Local-First AI Services Health & Job Queue ───────────────────────

  app.get("/api/system/local-status", requireAdmin, async (_req, res) => {
    try {
      const status = await getLocalServiceStatus();
      res.json(status);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Could not probe local services.";
      res.status(500).json({ error: message });
    }
  });

  // ── Autonomous Niche Brief Discovery ──────────────────────────────────

  app.post("/api/newsroom/discover-briefs", requireAdmin, async (req, res) => {
    const body = req.body as { niche?: Niche | "All"; maxStories?: number };
    const limit = Math.min(Math.max(Number(body.maxStories || 1), 1), 3);
    const candidates = store
      .getClusters({ niche: body.niche ?? "All", limit: 30, excludeCompleted: true })
      .filter((c) => !c.briefedStoryId)
      .slice(0, limit);

    if (candidates.length === 0) {
      res.status(400).json({ error: "No unbriefed story clusters match this niche filter yet." });
      return;
    }

    const created: StoryRecord[] = [];
    try {
      for (const cluster of candidates) {
        const story = createStoryFromSources({
          articleIds: cluster.articleIds.slice(0, 6),
          clusterId: cluster.id,
          topicTitle: cluster.leadTitle,
          niche: cluster.niche,
          region: cluster.region,
          category: cluster.category,
          newsworthinessScore: cluster.newsworthinessScore,
        });
        const archive = store
          .getArticles({ niche: story.niche, limit: 15 })
          .filter((a) => !story.sourceArticleIds.includes(a.id));
        story.research = await runResearchAgent(story, archive);
        story.editorRanking = await runChiefEditorRanking(story);
        story.status = story.editorRanking.selected ? "selected" : "brief_submitted";
        story.updatedAt = new Date().toISOString();
        store.appendStoryEvent(story, {
          type: "status_change",
          actor: "agent",
          summary: `Discovered & briefed by ${story.niche} Research Agent`,
          note: story.editorRanking.rankingRationale,
        });
        store.saveStory(story);
        created.push(story);
      }
      res.status(201).json({ stories: created });
    } catch (err) {
      const { status, message } = parseAiError(err);
      res.status(status).json({ error: message, stories: created });
    }
  });

  // ── Stories & FSM Lifecycle API ───────────────────────────────────────

  app.get("/api/stories", requireAdmin, (_req, res) => {
    res.json({ stories: store.getStories() });
  });

  app.post("/api/stories", requireAdmin, (req, res) => {
    try {
      const body = req.body as {
        articleIds?: string[];
        clusterId?: string;
        topicTitle?: string;
        niche?: Niche;
        region?: Region;
        category?: Category;
        customAngle?: string;
      };

      if (body.clusterId) {
        const cluster = store.getClusterById(body.clusterId);
        if (!cluster) {
          res.status(404).json({ error: "Story cluster not found." });
          return;
        }
        if (cluster.briefedStoryId) {
          const existing = store.getStoryById(cluster.briefedStoryId);
          if (existing) {
            res.json({ story: existing });
            return;
          }
        }
        const story = createStoryFromSources({
          articleIds: cluster.articleIds.slice(0, 6),
          clusterId: cluster.id,
          topicTitle: cluster.leadTitle,
          niche: cluster.niche,
          region: cluster.region,
          category: cluster.category,
          newsworthinessScore: cluster.newsworthinessScore,
          customAngle: body.customAngle,
        });
        res.status(201).json({ story });
        return;
      }

      const story = createStoryFromSources({
        articleIds: Array.isArray(body.articleIds) ? body.articleIds.slice(0, 12) : [],
        topicTitle: body.topicTitle,
        niche: body.niche,
        region: body.region,
        category: body.category,
        customAngle: body.customAngle,
      });
      res.status(201).json({ story });
    } catch (err) {
      const message = err instanceof Error ? err.message : "Could not create story dossier.";
      res.status(400).json({ error: message });
    }
  });

  app.post("/api/stories/:id/agents/:agent", requireAdmin, async (req, res) => {
    const story = store.getStoryById(req.params.id);
    if (!story) {
      res.status(404).json({ error: "Story dossier not found." });
      return;
    }

    const body = req.body as { customAngle?: unknown };
    if (typeof body?.customAngle === "string") {
      story.customAngle = body.customAngle.trim().slice(0, 500);
    }

    const agent = req.params.agent;
    try {
      if (agent === "research") {
        const archive = store
          .getArticles({ niche: story.niche, limit: 15 })
          .filter((a) => !story.sourceArticleIds.includes(a.id));
        story.research = await runResearchAgent(story, archive);
        story.status = "brief_submitted";
        store.appendStoryEvent(story, {
          type: "status_change",
          actor: "agent",
          summary: `Research brief updated (${story.research.confidenceLevel} confidence)`,
          note: "",
        });
      } else if (agent === "editor_rank") {
        story.editorRanking = await runChiefEditorRanking(story);
        story.status = story.editorRanking.selected ? "selected" : "dropped";
        store.appendStoryEvent(story, {
          type: "status_change",
          actor: "agent",
          summary: `Chief Editor ranked story: ${story.editorRanking.priorityTier}`,
          note: story.editorRanking.rankingRationale,
        });
      } else if (agent === "journalist") {
        const revisionNote =
          story.status === "revision_requested" && story.factCheck
            ? story.factCheck.correctionsRecommended.join("\n")
            : undefined;
        story.article = await runJournalistAgent(story, revisionNote);
        story.status = "fact_checking";
        store.appendStoryEvent(story, {
          type: "status_change",
          actor: "agent",
          summary: "Article drafted — ready for Fact-Checker audit",
          note: "",
        });
      } else if (agent === "factcheck") {
        story.factCheck = await runFactCheckerAgent(story);
        story.status =
          story.factCheck.overallAssessment === "flag" && story.factCheck.unverifiedCount > 0
            ? "revision_requested"
            : "editor_qa";
        store.appendStoryEvent(story, {
          type: "status_change",
          actor: "agent",
          summary: `Fact-check complete (${story.factCheck.overallAssessment})`,
          note: story.factCheck.summary,
        });
      } else if (agent === "seo") {
        story.seo = await runSeoAgent(story);
        store.appendStoryEvent(story, {
          type: "status_change",
          actor: "agent",
          summary: "SEO & distribution metadata generated",
          note: story.seo.slug,
        });
      } else if (agent === "editor_qa") {
        story.editorQa = await runChiefEditorQaAgent(story);
        story.status = "human_review";
        store.appendStoryEvent(story, {
          type: "status_change",
          actor: "agent",
          summary: `Chief Editor QA complete (${story.editorQa.recommendation})`,
          note: story.editorQa.editorialSummary,
        });
      } else if (agent === "pipeline") {
        const updated = await runAutonomousPipeline(story);
        res.json({ story: updated, agentLogs: store.getAgentLogs(40) });
        return;
      } else {
        res.status(400).json({ error: `Unknown agent stage: ${agent}` });
        return;
      }

      story.updatedAt = new Date().toISOString();
      store.saveStory(story);
      res.json({ story, agentLogs: store.getAgentLogs(40) });
    } catch (err) {
      const { status, message } = parseAiError(err);
      res.status(status).json({ error: message });
    }
  });

  app.patch("/api/stories/:id/transition", requireAdmin, (req, res) => {
    const story = store.getStoryById(req.params.id);
    if (!story) {
      res.status(404).json({ error: "Story not found." });
      return;
    }

    const body = req.body as {
      status?: StoryStatus;
      note?: string;
      scheduledFor?: string | null;
    };

    const allowed: StoryStatus[] = [
      "approved",
      "revision_requested",
      "rejected",
      "scheduled",
      "published",
      "updated",
      "retracted",
      "human_review",
    ];
    if (!body.status || !allowed.includes(body.status)) {
      res.status(400).json({ error: "Invalid workflow transition." });
      return;
    }
    if ((body.status === "published" || body.status === "approved") && !story.article) {
      res.status(400).json({ error: "Cannot approve or publish a story without an article draft." });
      return;
    }

    const note = typeof body.note === "string" ? body.note.trim().slice(0, 800) : "";
    if (
      (body.status === "approved" || body.status === "published") &&
      story.status === body.status &&
      note === (story.humanNotes || "")
    ) {
      res.json({ story });
      return;
    }

    const now = new Date().toISOString();
    story.status = body.status;
    story.updatedAt = now;
    if (note) story.humanNotes = note;

    if (body.status === "published" && !story.publishedAt) {
      story.publishedAt = now;
      story.scheduledFor = null;
    } else if (body.status === "scheduled" && body.scheduledFor) {
      story.scheduledFor = body.scheduledFor;
    } else if (body.status === "retracted") {
      story.retractedReason = note || "Retracted by editorial desk pending verification.";
    }

    const eventTypeMap: Record<string, StoryRecord["events"][number]["type"]> = {
      approved: "approved",
      revision_requested: "revision_requested",
      rejected: "rejected",
      scheduled: "scheduled",
      published: "published",
      updated: "correction",
      retracted: "retracted",
      human_review: "status_change",
    };

    const summaryMap: Record<string, string> = {
      approved: "Approved by human editor",
      revision_requested: "Revision requested by human editor",
      rejected: "Rejected by human editor",
      scheduled: `Scheduled for publication`,
      published: "Published to public news edition",
      updated: "Correction / update published",
      retracted: "Article retracted from public edition",
      human_review: "Returned to human review queue",
    };

    const adminName = req.auth?.user.fullName || "admin";
    store.appendStoryEvent(story, {
      type: eventTypeMap[body.status] ?? "status_change",
      actor: "human_editor",
      summary: `${summaryMap[body.status] ?? `Status set to ${body.status}`} (${adminName})`,
      note,
    });

    store.saveStory(story);
    authStore.appendAuditLog({
      userId: req.auth?.userId ?? null,
      eventType: `editorial_${body.status}`,
      actorRole: req.auth?.role ?? "ADMIN",
      ipAddress: getClientIp(req),
      userAgent: req.headers["user-agent"] ?? null,
      outcome: "ok",
      detail: `story=${story.id}`,
    });
    res.json({ story });
  });

  app.delete("/api/stories/:id", requireAdmin, (req, res) => {
    const ok = store.deleteStory(req.params.id);
    if (!ok) {
      res.status(404).json({ error: "Story not found." });
      return;
    }
    authStore.appendAuditLog({
      userId: req.auth?.userId ?? null,
      eventType: "editorial_story_deleted",
      actorRole: req.auth?.role ?? "ADMIN",
      ipAddress: getClientIp(req),
      userAgent: req.headers["user-agent"] ?? null,
      outcome: "ok",
      detail: `story=${req.params.id}`,
    });
    res.json({ ok: true });
  });

  // ── Vite Dev Middleware or Static Production Build ────────────────────

  if (!isProduction) {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.join(PROJECT_ROOT, "dist");
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get("*", (_req, res) => {
        res.sendFile(path.join(distDir, "index.html"));
      });
    }
  }

  // ── 30-Minute Automatic Ingestion Scheduler ───────────────────────────

  const intervalMs = FETCH_INTERVAL_MINUTES * 60 * 1000;
  const scheduleNext = () => {
    store.setNextScheduledFetchAt(new Date(Date.now() + intervalMs).toISOString());
  };

  setInterval(() => {
    scheduleNext();
    void fetchAllFeeds("scheduled").catch((err) => {
      console.error("[Scheduler] Scheduled RSS fetch failed:", err);
    });
  }, intervalMs);

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`[POLYMATHISIAN] Autonomous Newsroom Platform running on http://localhost:${PORT}`);
    scheduleNext();
    void fetchAllFeeds("startup").catch((err) => {
      console.error("[Scheduler] Startup RSS fetch failed:", err);
    });
  });
}

void createServer();
