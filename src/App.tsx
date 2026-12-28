import { useCallback, useEffect, useState } from "react";
import { Header, type NavTab } from "./components/Header";
import { EditionView } from "./components/EditionView";
import { WireView } from "./components/WireView";
import { DeskView } from "./components/DeskView";
import { QueueView, type QueueFilter } from "./components/QueueView";
import { OpsView } from "./components/OpsView";
import {
  createStoryDossier,
  discoverNicheBriefs,
  fetchNewsroomSnapshot,
  fetchPublicArticles,
  fetchStories,
  removeStory,
  runStoryAgent,
  transitionStoryStatus,
  triggerManualFetch,
  type AgentStage,
} from "./lib/api";
import type {
  AgentExecutionLog,
  AgentManifest,
  AiMonitoringSummary,
  Article,
  Category,
  FeedStatus,
  FetchLog,
  NewsroomStats,
  Niche,
  Region,
  StoryCluster,
  StoryRecord,
  StoryStatus,
} from "./lib/types";

const EMPTY_STATS: NewsroomStats = {
  totalArticles: 0,
  totalClusters: 0,
  last24Hours: 0,
  financeCount: 0,
  techCount: 0,
  businessCount: 0,
  feedsConfigured: 11,
  healthyFeeds: 0,
  storiesCount: 0,
  publishedCount: 0,
  humanReviewCount: 0,
  lastFetchAt: null,
  nextScheduledFetchAt: null,
  intervalMinutes: 30,
  isFetching: false,
};

export default function App() {
  const [activeTab, setActiveTab] = useState<NavTab>("wire");

  // Wire filters
  const [niche, setNiche] = useState<Niche | "All">("All");
  const [region, setRegion] = useState<Region | "All">("All");
  const [category, setCategory] = useState<Category | "All">("All");
  const [search, setSearch] = useState("");

  // Newsroom snapshot state
  const [articles, setArticles] = useState<Article[]>([]);
  const [clusters, setClusters] = useState<StoryCluster[]>([]);
  const [feeds, setFeeds] = useState<FeedStatus[]>([]);
  const [fetchLogs, setFetchLogs] = useState<FetchLog[]>([]);
  const [agents, setAgents] = useState<AgentManifest[]>([]);
  const [agentLogs, setAgentLogs] = useState<AgentExecutionLog[]>([]);
  const [aiMonitoring, setAiMonitoring] = useState<AiMonitoringSummary | undefined>(undefined);
  const [stats, setStats] = useState<NewsroomStats>(EMPTY_STATS);
  const [isLoadingWire, setIsLoadingWire] = useState(true);
  const [isFetching, setIsFetching] = useState(false);

  // Stories & Public Edition state
  const [stories, setStories] = useState<StoryRecord[]>([]);
  const [published, setPublished] = useState<StoryRecord[]>([]);
  const [activeStoryId, setActiveStoryId] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  const [runningAgent, setRunningAgent] = useState<AgentStage | null>(null);
  const [queueFilter, setQueueFilter] = useState<QueueFilter>("all");
  const [transitioningStoryId, setTransitioningStoryId] = useState<string | null>(null);
  const [transitioningStatus, setTransitioningStatus] = useState<StoryStatus | null>(null);
  const [isDiscovering, setIsDiscovering] = useState(false);
  const [readerMode, setReaderMode] = useState(false);
  const [banner, setBanner] = useState<string | null>(null);
  const [aiError, setAiError] = useState<string | null>(null);

  const loadSnapshot = useCallback(async () => {
    try {
      const snap = await fetchNewsroomSnapshot({ niche, region, category, search });
      setArticles(snap.articles);
      setClusters(snap.clusters);
      setFeeds(snap.feeds);
      setFetchLogs(snap.logs);
      setStats(snap.stats);
      setAgents(snap.agents);
      setAgentLogs(snap.agentLogs);
      setAiMonitoring(snap.aiMonitoring);
      setIsFetching(snap.stats.isFetching);
    } catch (err) {
      setBanner(err instanceof Error ? err.message : "Failed to load newsroom snapshot.");
    } finally {
      setIsLoadingWire(false);
    }
  }, [niche, region, category, search]);

  const loadStories = useCallback(async () => {
    try {
      const [all, pub] = await Promise.all([fetchStories(), fetchPublicArticles()]);
      setStories(all);
      setPublished(pub);
    } catch {
      // Quiet retry on next action
    }
  }, []);

  useEffect(() => {
    void loadSnapshot();
  }, [loadSnapshot]);

  useEffect(() => {
    void loadStories();
  }, [loadStories]);

  // Poll gently while initial startup or manual ingestion runs.
  useEffect(() => {
    if (!isFetching && stats.totalArticles > 0) return;
    const timer = window.setInterval(() => {
      void loadSnapshot();
    }, 3500);
    return () => window.clearInterval(timer);
  }, [isFetching, stats.totalArticles, loadSnapshot]);

  // Poll stories live while an autonomous pipeline runs so Queue reflects each stage.
  useEffect(() => {
    if (runningAgent !== "pipeline") return;
    const timer = window.setInterval(() => {
      void loadStories();
    }, 4000);
    return () => window.clearInterval(timer);
  }, [runningAgent, loadStories]);

  // Refresh stories whenever navigating to Queue or Desk so Approval List stays current.
  useEffect(() => {
    if (activeTab === "queue" || activeTab === "desk") {
      void loadStories();
    }
  }, [activeTab, loadStories]);

  const handleFetchNow = async (force = false) => {
    setIsFetching(true);
    setBanner(null);
    try {
      const result = await triggerManualFetch(force);
      setFeeds(result.feeds);
      setStats(result.stats);
      setBanner(
        `Sweep complete: ${result.log.newCount} new, ${result.log.duplicateCount} duplicates, ${result.log.errorCount} errors${
          result.log.skippedCount > 0 ? `, ${result.log.skippedCount} in cooldown` : ""
        }.`
      );
      await loadSnapshot();
    } catch (err) {
      setBanner(err instanceof Error ? err.message : "Feed collection failed.");
    } finally {
      setIsFetching(false);
    }
  };

  const handleOpenCluster = async (cluster: StoryCluster) => {
    setAiError(null);
    try {
      const story = await createStoryDossier({ clusterId: cluster.id });
      setStories((prev) => [story, ...prev.filter((s) => s.id !== story.id)]);
      setActiveStoryId(story.id);
      setActiveTab("desk");
      void loadSnapshot();
    } catch (err) {
      setBanner(err instanceof Error ? err.message : "Could not open cluster dossier.");
    }
  };

  const resolveMetaForArticleId = (articleId: string) => {
    const art = articles.find((a) => a.id === articleId);
    if (art) {
      return {
        topicTitle: art.title,
        niche: art.niche,
        region: art.region,
        category: art.category,
      };
    }
    const cluster = clusters.find((c) => c.leadArticleId === articleId);
    if (cluster) {
      return {
        topicTitle: cluster.leadTitle,
        niche: cluster.niche,
        region: cluster.region,
        category: cluster.category,
      };
    }
    return {};
  };

  const handleOpenArticles = async (articleIds: string[]) => {
    if (articleIds.length === 0) return;
    setAiError(null);
    try {
      const meta = resolveMetaForArticleId(articleIds[0]);
      const story = await createStoryDossier({
        articleIds: articleIds.slice(0, 12),
        ...meta,
      });
      setStories((prev) => [story, ...prev.filter((s) => s.id !== story.id)]);
      setActiveStoryId(story.id);
      setSelectedIds([]);
      setActiveTab("desk");
      void loadSnapshot();
    } catch (err) {
      setBanner(err instanceof Error ? err.message : "Could not open source dossier.");
    }
  };

  const handleToggleSelectMany = (ids: string[]) => {
    setSelectedIds((prev) => {
      const allIncluded = ids.length > 0 && ids.every((id) => prev.includes(id));
      if (allIncluded) {
        return prev.filter((id) => !ids.includes(id));
      }
      return Array.from(new Set([...prev, ...ids]));
    });
  };

  const handleRunPipelineForArticles = async (articleIds: string[]) => {
    if (articleIds.length === 0) return;
    const batch = articleIds.slice(0, 12);
    setAiError(null);
    setBanner(
      batch.length === 1
        ? "Running full 6-stage pipeline..."
        : `Running combined 6-stage pipeline across ${batch.length} sources...`
    );
    setRunningAgent("pipeline");
    try {
      const meta = resolveMetaForArticleId(batch[0]);
      const story = await createStoryDossier({
        articleIds: batch,
        ...meta,
      });
      setStories((prev) => [story, ...prev.filter((s) => s.id !== story.id)]);
      setActiveStoryId(story.id);
      setSelectedIds([]);
      setQueueFilter("review");
      setActiveTab("queue");

      const res = await runStoryAgent(story.id, "pipeline");
      setStories((prev) => prev.map((s) => (s.id === res.story.id ? res.story : s)));
      setAgentLogs(res.agentLogs);
      setBanner(
        `Pipeline finished for "${res.story.article?.headline || res.story.topicTitle}" — ready in Needs Approval.`
      );
      void loadSnapshot();
      void loadStories();
    } catch (err) {
      const message = err instanceof Error ? err.message : "Full pipeline run failed.";
      setAiError(message);
      setBanner(message);
      void loadStories();
    } finally {
      setRunningAgent(null);
    }
  };

  const handleRunSeparatePipelines = async (articleIds: string[]) => {
    const batch = Array.from(new Set(articleIds)).slice(0, 15);
    if (batch.length === 0) return;
    setAiError(null);
    setRunningAgent("pipeline");
    setSelectedIds([]);
    setQueueFilter("review");
    setActiveTab("queue");

    let completed = 0;
    const failed: string[] = [];

    try {
      const createdStories: StoryRecord[] = [];
      for (const artId of batch) {
        try {
          const meta = resolveMetaForArticleId(artId);
          const story = await createStoryDossier({
            articleIds: [artId],
            ...meta,
          });
          createdStories.push(story);
        } catch (err) {
          failed.push(err instanceof Error ? err.message : artId);
        }
      }

      if (createdStories.length > 0) {
        setStories((prev) => [
          ...createdStories,
          ...prev.filter((s) => !createdStories.some((c) => c.id === s.id)),
        ]);
        setActiveStoryId(createdStories[0].id);
      }

      for (let i = 0; i < createdStories.length; i += 1) {
        const target = createdStories[i];
        setBanner(
          `Running pipeline ${i + 1} of ${createdStories.length}: "${target.topicTitle.slice(0, 68)}"...`
        );
        try {
          const res = await runStoryAgent(target.id, "pipeline");
          setStories((prev) => prev.map((s) => (s.id === res.story.id ? res.story : s)));
          setAgentLogs(res.agentLogs);
          completed += 1;
        } catch (err) {
          failed.push(
            `${target.topicTitle.slice(0, 40)}: ${err instanceof Error ? err.message : "failed"}`
          );
        }
      }

      setBanner(
        failed.length === 0
          ? `Completed all ${completed} pipelines — every item is ready below in Needs Approval.`
          : `Completed ${completed} of ${batch.length} pipelines (${failed.length} failed: ${failed[0]}).`
      );
      void loadSnapshot();
      void loadStories();
    } finally {
      setRunningAgent(null);
    }
  };

  const handleDiscoverBrief = async () => {
    setIsDiscovering(true);
    setAiError(null);
    setBanner(null);
    try {
      const created = await discoverNicheBriefs(niche, 1);
      if (created.length > 0) {
        const story = created[0];
        setStories((prev) => [story, ...prev.filter((s) => s.id !== story.id)]);
        setActiveStoryId(story.id);
        setActiveTab("desk");
        setBanner(
          `${story.niche} Research Agent submitted a brief and Chief Editor ranked it "${
            story.editorRanking?.priorityTier || "queued"
          }".`
        );
        void loadSnapshot();
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : "Auto-brief failed.";
      setBanner(message);
    } finally {
      setIsDiscovering(false);
    }
  };

  const handleRunAgent = async (storyId: string, agent: AgentStage, customAngle?: string) => {
    setRunningAgent(agent);
    setAiError(null);
    try {
      const res = await runStoryAgent(storyId, agent, customAngle);
      setStories((prev) => prev.map((s) => (s.id === res.story.id ? res.story : s)));
      setAgentLogs(res.agentLogs);
      void loadSnapshot();
    } catch (err) {
      setAiError(err instanceof Error ? err.message : "Editorial agent failed.");
    } finally {
      setRunningAgent(null);
    }
  };

  const handleTransition = async (storyId: string, status: StoryStatus, note: string) => {
    setAiError(null);
    setTransitioningStoryId(storyId);
    setTransitioningStatus(status);
    try {
      const updated = await transitionStoryStatus(storyId, status, note);
      setStories((prev) => prev.map((s) => (s.id === updated.id ? updated : s)));
      if (status === "approved" || status === "scheduled" || status === "published" || status === "updated") {
        const doneIds = new Set(updated.sourceArticleIds);
        setSelectedIds((prev) => prev.filter((id) => !doneIds.has(id)));
      }
      const pub = await fetchPublicArticles();
      setPublished(pub);
      void loadSnapshot();
      const label = updated.article?.headline || updated.topicTitle;
      if (status === "published") {
        setBanner(`Published "${label}" to the public Edition.`);
      } else if (status === "approved") {
        setBanner(`Approved "${label}" — ready to publish to the public Edition.`);
      } else if (status === "revision_requested") {
        setBanner(`Revision requested for "${label}".`);
      } else if (status === "rejected") {
        setBanner(`Rejected "${label}".`);
      } else if (status === "updated") {
        setBanner(`Posted correction to "${label}".`);
      } else if (status === "retracted") {
        setBanner(`Retracted "${label}" from the public Edition.`);
      } else {
        setBanner(`Updated story status to "${status.replace("_", " ")}".`);
      }
    } catch (err) {
      setAiError(err instanceof Error ? err.message : "Could not update story status.");
    } finally {
      setTransitioningStoryId(null);
      setTransitioningStatus(null);
    }
  };

  const handleBulkTransition = async (storyIds: string[], status: StoryStatus) => {
    setAiError(null);
    let updatedCount = 0;
    for (const sid of storyIds) {
      setTransitioningStoryId(sid);
      setTransitioningStatus(status);
      try {
        const existing = stories.find((s) => s.id === sid);
        const updated = await transitionStoryStatus(sid, status, existing?.humanNotes || "");
        setStories((prev) => prev.map((s) => (s.id === updated.id ? updated : s)));
        updatedCount += 1;
      } catch {
        // Continue transitioning remaining items.
      }
    }
    setTransitioningStoryId(null);
    setTransitioningStatus(null);
    if (status === "approved" || status === "scheduled" || status === "published" || status === "updated") {
      const doneIds = new Set<string>();
      for (const sid of storyIds) {
        const st = stories.find((s) => s.id === sid);
        st?.sourceArticleIds.forEach((id) => doneIds.add(id));
      }
      setSelectedIds((prev) => prev.filter((id) => !doneIds.has(id)));
    }
    const pub = await fetchPublicArticles();
    setPublished(pub);
    void loadSnapshot();
    if (status === "approved") {
      setQueueFilter("approved");
      setBanner(`Approved ${updatedCount} of ${storyIds.length} stories — ready to publish.`);
    } else if (status === "published") {
      setQueueFilter("published");
      setBanner(`Published ${updatedCount} of ${storyIds.length} stories to the public Edition.`);
    } else {
      setBanner(`Updated ${updatedCount} stories.`);
    }
  };

  const handleDeleteStory = async (storyId: string) => {
    try {
      await removeStory(storyId);
      setStories((prev) => prev.filter((s) => s.id !== storyId));
      setPublished((prev) => prev.filter((s) => s.id !== storyId));
      if (activeStoryId === storyId) setActiveStoryId(null);
      void loadSnapshot();
    } catch (err) {
      setBanner(err instanceof Error ? err.message : "Failed to delete story.");
    }
  };

  const activeStory = stories.find((s) => s.id === activeStoryId) ?? null;

  return (
    <div className="min-h-screen bg-paper text-ink">
      {readerMode ? (
        <header className="sticky top-0 z-30 border-b border-rule bg-paper/95 backdrop-blur-sm">
          <div className="mx-auto flex h-16 max-w-[1360px] items-center justify-between gap-6 px-6 lg:px-10">
            <span className="font-sans text-lg font-semibold tracking-[0.22em] text-ink whitespace-nowrap">
              POLYMATHISIAN
            </span>
            <button
              type="button"
              onClick={() => setReaderMode(false)}
              className="cursor-pointer rounded-md border border-rule-strong bg-surface px-3.5 py-1.5 text-xs font-medium text-ink whitespace-nowrap hover:border-cyan-accent hover:text-cyan-accent"
            >
              Exit Reader View
            </button>
          </div>
        </header>
      ) : (
        <Header
          activeTab={activeTab}
          onTabChange={(t) => {
            setActiveTab(t);
            setReaderMode(false);
          }}
          onFetchNow={() => void handleFetchNow(false)}
          isFetching={isFetching}
        />
      )}

      <main className="mx-auto max-w-[1360px] px-6 py-8 lg:px-10 lg:py-10">
        {banner && !readerMode && (
          <div className="mb-6 flex items-center justify-between gap-4 rounded-md border border-rule bg-surface px-4 py-2.5 text-xs text-ink">
            <span>{banner}</span>
            <button
              type="button"
              onClick={() => setBanner(null)}
              className="cursor-pointer font-medium text-ink-muted hover:text-ink"
            >
              Dismiss
            </button>
          </div>
        )}

        {(activeTab === "edition" || readerMode) && (
          <EditionView
            published={published}
            readerMode={readerMode}
            onToggleReaderMode={() => setReaderMode((v) => !v)}
            onGoToWire={() => {
              setReaderMode(false);
              setActiveTab("wire");
            }}
            onGoToQueue={() => {
              setReaderMode(false);
              setActiveTab("queue");
            }}
          />
        )}

        {!readerMode && activeTab === "wire" && (
          <WireView
            articles={articles}
            clusters={clusters}
            stats={stats}
            niche={niche}
            region={region}
            category={category}
            search={search}
            onNicheChange={setNiche}
            onRegionChange={setRegion}
            onCategoryChange={setCategory}
            onSearchChange={setSearch}
            selectedIds={selectedIds}
            onToggleSelect={(id) =>
              setSelectedIds((prev) =>
                prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
              )
            }
            onToggleSelectMany={handleToggleSelectMany}
            onClearSelection={() => setSelectedIds([])}
            onOpenClusterInDesk={(c) => void handleOpenCluster(c)}
            onOpenArticlesInDesk={(list) => void handleOpenArticles(list)}
            onRunPipelineForArticles={handleRunPipelineForArticles}
            onRunSeparatePipelines={handleRunSeparatePipelines}
            onDiscoverBrief={handleDiscoverBrief}
            isDiscovering={isDiscovering}
            isLoading={isLoadingWire}
            isFetching={isFetching}
            isRunningPipeline={runningAgent === "pipeline"}
            onFetchNow={() => void handleFetchNow(false)}
          />
        )}

        {!readerMode && activeTab === "desk" && (
          <DeskView
            activeStory={activeStory}
            stories={stories}
            clusters={clusters}
            onSelectStory={(id) => {
              setActiveStoryId(id);
              setAiError(null);
            }}
            onOpenCluster={handleOpenCluster}
            onRunAgent={handleRunAgent}
            onTransition={handleTransition}
            onDeleteStory={handleDeleteStory}
            runningAgent={runningAgent}
            transitioningStoryId={transitioningStoryId}
            transitioningStatus={transitioningStatus}
            error={aiError}
          />
        )}

        {!readerMode && activeTab === "queue" && (
          <QueueView
            stories={stories}
            filter={queueFilter}
            onFilterChange={setQueueFilter}
            onOpenStory={(id) => {
              setActiveStoryId(id);
              setActiveTab("desk");
              setAiError(null);
            }}
            onTransition={handleTransition}
            onBulkTransition={handleBulkTransition}
            onDeleteStory={handleDeleteStory}
            transitioningStoryId={transitioningStoryId}
            transitioningStatus={transitioningStatus}
          />
        )}

        {!readerMode && activeTab === "ops" && (
          <OpsView
            agents={agents}
            agentLogs={agentLogs}
            aiMonitoring={aiMonitoring}
            feeds={feeds}
            fetchLogs={fetchLogs}
            stats={stats}
            isFetching={isFetching}
            onFetchNow={(force) => void handleFetchNow(force)}
          />
        )}
      </main>

      <footer className="mt-14 border-t border-rule">
        <div className="mx-auto flex max-w-[1360px] flex-col items-start justify-between gap-2 px-6 py-6 text-xs text-ink-subtle sm:flex-row sm:items-center lg:px-10">
          <p>
            <span className="font-semibold tracking-[0.14em] text-ink">POLYMATHISIAN</span> · One
            Intelligence. Every Perspective.
          </p>
          <p>All published reports include full source attribution and human editorial sign-off.</p>
        </div>
      </footer>
    </div>
  );
}
