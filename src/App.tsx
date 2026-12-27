import { useCallback, useEffect, useState } from "react";
import { Header, type NavTab } from "./components/Header";
import { EditionView } from "./components/EditionView";
import { WireView } from "./components/WireView";
import { DeskView } from "./components/DeskView";
import { QueueView } from "./components/QueueView";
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
  const [stats, setStats] = useState<NewsroomStats>(EMPTY_STATS);
  const [isLoadingWire, setIsLoadingWire] = useState(true);
  const [isFetching, setIsFetching] = useState(false);

  // Stories & Public Edition state
  const [stories, setStories] = useState<StoryRecord[]>([]);
  const [published, setPublished] = useState<StoryRecord[]>([]);
  const [activeStoryId, setActiveStoryId] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  const [runningAgent, setRunningAgent] = useState<AgentStage | null>(null);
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

  const handleOpenArticles = async (selected: Article[]) => {
    if (selected.length === 0) return;
    setAiError(null);
    try {
      const story = await createStoryDossier({
        articleIds: selected.map((a) => a.id),
        topicTitle: selected[0].title,
        niche: selected[0].niche,
        region: selected[0].region,
        category: selected[0].category,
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

  const handleRunPipelineForArticles = async (selected: Article[]) => {
    if (selected.length === 0) return;
    setAiError(null);
    setBanner(null);
    setRunningAgent("pipeline");
    try {
      const story = await createStoryDossier({
        articleIds: selected.slice(0, 8).map((a) => a.id),
        topicTitle: selected[0].title,
        niche: selected[0].niche,
        region: selected[0].region,
        category: selected[0].category,
      });
      setStories((prev) => [story, ...prev.filter((s) => s.id !== story.id)]);
      setActiveStoryId(story.id);
      setSelectedIds([]);
      setActiveTab("desk");

      const res = await runStoryAgent(story.id, "pipeline");
      setStories((prev) => prev.map((s) => (s.id === res.story.id ? res.story : s)));
      setAgentLogs(res.agentLogs);
      setBanner(
        `Full pipeline finished for "${res.story.article?.headline || res.story.topicTitle}" — ready for human review.`
      );
      void loadSnapshot();
    } catch (err) {
      const message = err instanceof Error ? err.message : "Full pipeline run failed.";
      setAiError(message);
      setBanner(message);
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
    try {
      const updated = await transitionStoryStatus(storyId, status, note);
      setStories((prev) => prev.map((s) => (s.id === updated.id ? updated : s)));
      const pub = await fetchPublicArticles();
      setPublished(pub);
      void loadSnapshot();
      if (status === "published") {
        setBanner(`Published "${updated.article?.headline || updated.topicTitle}" to the public Edition.`);
      } else {
        setBanner(`Updated story status to "${status.replace("_", " ")}".`);
      }
    } catch (err) {
      setAiError(err instanceof Error ? err.message : "Could not update story status.");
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
            error={aiError}
          />
        )}

        {!readerMode && activeTab === "queue" && (
          <QueueView
            stories={stories}
            onOpenStory={(id) => {
              setActiveStoryId(id);
              setActiveTab("desk");
              setAiError(null);
            }}
            onDeleteStory={handleDeleteStory}
          />
        )}

        {!readerMode && activeTab === "ops" && (
          <OpsView
            agents={agents}
            agentLogs={agentLogs}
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
