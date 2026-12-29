import { useCallback, useEffect, useState } from "react";
import { Header, type NavTab } from "./components/Header";
import { EditionView } from "./components/EditionView";
import { WireView } from "./components/WireView";
import { DeskView } from "./components/DeskView";
import { QueueView, type QueueFilter } from "./components/QueueView";
import { OpsView } from "./components/OpsView";
import { AuthPages, type AuthRoute } from "./components/AuthPages";
import { AccountView } from "./components/AccountView";
import { AdminDashboardView } from "./components/AdminDashboardView";
import {
  ApiError,
  createStoryDossier,
  discoverNicheBriefs,
  fetchAuthStatus,
  fetchNewsroomSnapshot,
  fetchPublicArticles,
  fetchStories,
  logoutUser,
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
  AuthStatus,
  AuthUser,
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

type AppRoute =
  | "edition"
  | "login"
  | "signup"
  | "verify-otp"
  | "forgot-password"
  | "reset-password"
  | "admin-setup"
  | "account"
  | "admin"
  | "wire"
  | "desk"
  | "queue"
  | "ops";

const ADMIN_ROUTES: ReadonlySet<AppRoute> = new Set(["admin", "wire", "desk", "queue", "ops"]);
const AUTH_ROUTES: ReadonlySet<AppRoute> = new Set([
  "login",
  "signup",
  "verify-otp",
  "forgot-password",
  "reset-password",
  "admin-setup",
]);

function parsePathname(pathname: string): AppRoute {
  const clean = pathname.replace(/\/+$/, "") || "/";
  switch (clean) {
    case "/":
    case "/edition":
      return "edition";
    case "/login":
      return "login";
    case "/signup":
      return "signup";
    case "/verify-otp":
      return "verify-otp";
    case "/forgot-password":
      return "forgot-password";
    case "/reset-password":
      return "reset-password";
    case "/admin-setup":
      return "admin-setup";
    case "/account":
      return "account";
    case "/admin":
    case "/users":
      return "admin";
    case "/wire":
      return "wire";
    case "/desk":
      return "desk";
    case "/queue":
      return "queue";
    case "/ops":
      return "ops";
    default:
      return "edition";
  }
}

export default function App() {
  const [route, setRoute] = useState<AppRoute>(() => parsePathname(window.location.pathname));

  // Authentication state (never stored in localStorage; verified via HttpOnly cookie).
  const [authStatus, setAuthStatus] = useState<AuthStatus | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const currentUser = authStatus?.user ?? null;
  const mustChangePassword = Boolean(currentUser?.mustChangePassword);
  const isAdmin = currentUser?.role === "ADMIN" && !mustChangePassword;

  // Wire filters
  const [niche, setNiche] = useState<Niche | "All">("All");
  const [region, setRegion] = useState<Region | "All">("All");
  const [category, setCategory] = useState<Category | "All">("All");
  const [search, setSearch] = useState("");

  // Newsroom snapshot state (loaded strictly for ADMIN sessions)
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

  const navigate = useCallback((path: string, replace = false) => {
    const targetRoute = parsePathname(path);
    if (window.location.pathname !== path) {
      if (replace) {
        window.history.replaceState({}, "", path);
      } else {
        window.history.pushState({}, "", path);
      }
    }
    setRoute(targetRoute);
    setReaderMode(false);
  }, []);

  useEffect(() => {
    const onPop = () => {
      setRoute(parsePathname(window.location.pathname));
      setReaderMode(false);
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  const refreshAuth = useCallback(async () => {
    try {
      const status = await fetchAuthStatus();
      setAuthStatus(status);
    } catch {
      setAuthStatus({
        authenticated: false,
        user: null,
        adminExists: true,
        bootstrapTokenRequired: false,
        otpChannels: {
          emailConfigured: false,
          emailProvider: "none",
          whatsappConfigured: false,
          whatsappProvider: "none",
        },
      });
    } finally {
      setAuthLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshAuth();
  }, [refreshAuth]);

  const loadPublicEdition = useCallback(async () => {
    try {
      const pub = await fetchPublicArticles();
      setPublished(pub);
    } catch {
      // Quiet retry on next interaction
    }
  }, []);

  useEffect(() => {
    void loadPublicEdition();
  }, [loadPublicEdition]);

  const loadSnapshot = useCallback(async () => {
    if (!isAdmin) return;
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
      if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
        await refreshAuth();
        return;
      }
      setBanner(err instanceof Error ? err.message : "Failed to load newsroom snapshot.");
    } finally {
      setIsLoadingWire(false);
    }
  }, [isAdmin, niche, region, category, search, refreshAuth]);

  const loadStories = useCallback(async () => {
    if (!isAdmin) return;
    try {
      const [all, pub] = await Promise.all([fetchStories(), fetchPublicArticles()]);
      setStories(all);
      setPublished(pub);
    } catch {
      // Quiet retry on next action
    }
  }, [isAdmin]);

  useEffect(() => {
    if (!isAdmin) {
      setArticles([]);
      setClusters([]);
      setStories([]);
      setSelectedIds([]);
      setActiveStoryId(null);
      return;
    }
    void loadSnapshot();
    void loadStories();
  }, [isAdmin, loadSnapshot, loadStories]);

  // Redirect unauthorized visitors and Viewers away from admin routes to public /edition;
  // force admins with temporary passwords to /account; gate /account behind /login.
  useEffect(() => {
    if (authLoading) return;
    if (ADMIN_ROUTES.has(route)) {
      if (mustChangePassword) {
        setBanner("Please change your temporary password before opening editorial tools.");
        navigate("/account", true);
        return;
      }
      if (!isAdmin) {
        setBanner("Administrator sign-in is required to access editorial tools.");
        navigate("/edition", true);
        return;
      }
    }
    if (!currentUser && route === "account") {
      navigate("/login", true);
    }
  }, [authLoading, currentUser, isAdmin, mustChangePassword, route, navigate]);

  // Poll gently while admin ingestion runs.
  useEffect(() => {
    if (!isAdmin) return;
    if (!isFetching && stats.totalArticles > 0) return;
    const timer = window.setInterval(() => {
      void loadSnapshot();
    }, 3500);
    return () => window.clearInterval(timer);
  }, [isAdmin, isFetching, stats.totalArticles, loadSnapshot]);

  // Poll stories live while an autonomous pipeline runs so Queue reflects each stage.
  useEffect(() => {
    if (!isAdmin || runningAgent !== "pipeline") return;
    const timer = window.setInterval(() => {
      void loadStories();
    }, 4000);
    return () => window.clearInterval(timer);
  }, [isAdmin, runningAgent, loadStories]);

  useEffect(() => {
    if (isAdmin && (route === "queue" || route === "desk")) {
      void loadStories();
    }
  }, [isAdmin, route, loadStories]);

  const handleAuthenticated = (user: AuthUser) => {
    setAuthStatus((prev) => ({
      authenticated: true,
      user,
      adminExists: user.role === "ADMIN" ? true : (prev?.adminExists ?? true),
      bootstrapTokenRequired: prev?.bootstrapTokenRequired ?? false,
      otpChannels: prev?.otpChannels ?? {
        emailConfigured: false,
        emailProvider: "none",
        whatsappConfigured: false,
        whatsappProvider: "none",
      },
    }));
    setBanner(
      user.mustChangePassword
        ? "Temporary password verified. Please set a new password to unlock the Admin Dashboard."
        : null
    );
    if (user.mustChangePassword) {
      navigate("/account", true);
    } else {
      navigate(user.role === "ADMIN" ? "/admin" : "/edition", true);
    }
  };

  const handleLogout = async () => {
    try {
      await logoutUser();
    } catch {
      // Clear client state even if session already expired.
    }
    setAuthStatus((prev) => (prev ? { ...prev, authenticated: false, user: null } : null));
    setArticles([]);
    setClusters([]);
    setStories([]);
    setSelectedIds([]);
    setActiveStoryId(null);
    setBanner("Signed out securely.");
    navigate("/edition", true);
  };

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
      navigate("/desk");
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
      navigate("/desk");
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
      navigate("/queue");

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
    navigate("/queue");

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
        navigate("/desk");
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
      if (
        status === "approved" ||
        status === "scheduled" ||
        status === "published" ||
        status === "updated"
      ) {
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
    if (
      status === "approved" ||
      status === "scheduled" ||
      status === "published" ||
      status === "updated"
    ) {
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
  const headerActiveTab: NavTab =
    route === "admin" ||
    route === "edition" ||
    route === "wire" ||
    route === "desk" ||
    route === "queue" ||
    route === "ops" ||
    route === "account"
      ? route
      : "edition";

  const isAuthPage = AUTH_ROUTES.has(route);
  const isAdminRoute = ADMIN_ROUTES.has(route);

  return (
    <div className="min-h-screen bg-paper text-ink">
      {isAdmin && readerMode ? (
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
          activeTab={headerActiveTab}
          user={currentUser}
          onNavigatePath={(path) => navigate(path)}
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

        {/* Auth Pages (/login, /signup, /verify-otp, /forgot-password, /reset-password, /admin-setup) */}
        {!readerMode && isAuthPage && (
          <AuthPages
            mode={route as AuthRoute}
            authStatus={authStatus}
            onNavigate={(path) => navigate(path)}
            onAuthenticated={handleAuthenticated}
            onRefreshAuth={refreshAuth}
          />
        )}

        {/* Authenticated Account Page */}
        {!readerMode && route === "account" && currentUser && (
          <AccountView
            user={currentUser}
            onUserUpdated={(updated) =>
              setAuthStatus((prev) => (prev ? { ...prev, user: updated } : null))
            }
            onLogout={handleLogout}
            onGoToAdmin={() => navigate("/admin")}
          />
        )}

        {/* Public Edition */}
        {((!isAuthPage && !isAdminRoute && route !== "account") || (isAdmin && readerMode)) && (
          <EditionView
            published={published}
            readerMode={isAdmin && readerMode}
            isAdmin={isAdmin}
            onToggleReaderMode={isAdmin ? () => setReaderMode((v) => !v) : undefined}
            onGoToWire={() => navigate(isAdmin ? "/wire" : "/login")}
            onGoToQueue={() => navigate(isAdmin ? "/queue" : "/login")}
          />
        )}

        {/* Admin Dashboard (/admin) */}
        {!readerMode && route === "admin" && isAdmin && currentUser && (
          <AdminDashboardView
            currentAdmin={currentUser}
            onNavigateTab={(tab) => navigate(`/${tab}`)}
          />
        )}

        {/* Admin Wire (/wire) */}
        {!readerMode && route === "wire" && isAdmin && (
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

        {/* Admin Desk (/desk) */}
        {!readerMode && route === "desk" && isAdmin && (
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

        {/* Admin Queue (/queue) */}
        {!readerMode && route === "queue" && isAdmin && (
          <QueueView
            stories={stories}
            filter={queueFilter}
            onFilterChange={setQueueFilter}
            onOpenStory={(id) => {
              setActiveStoryId(id);
              navigate("/desk");
              setAiError(null);
            }}
            onTransition={handleTransition}
            onBulkTransition={handleBulkTransition}
            onDeleteStory={handleDeleteStory}
            transitioningStoryId={transitioningStoryId}
            transitioningStatus={transitioningStatus}
          />
        )}

        {/* Admin Ops (/ops) */}
        {!readerMode && route === "ops" && isAdmin && (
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
