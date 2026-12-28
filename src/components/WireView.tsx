import { useState } from "react";
import { ArrowUpRight, Check, Layers, Loader2, PenLine, Play, Search, Sparkles, X } from "lucide-react";
import type { Article, Category, NewsroomStats, Niche, Region, StoryCluster } from "../lib/types";
import {
  CATEGORY_OPTIONS,
  formatRelativeTime,
  formatUtcTimestamp,
  NICHE_OPTIONS,
} from "../lib/format";

interface WireViewProps {
  articles: Article[];
  clusters: StoryCluster[];
  stats: NewsroomStats;
  niche: Niche | "All";
  region: Region | "All";
  category: Category | "All";
  search: string;
  onNicheChange: (niche: Niche | "All") => void;
  onRegionChange: (region: Region | "All") => void;
  onCategoryChange: (category: Category | "All") => void;
  onSearchChange: (search: string) => void;
  selectedIds: string[];
  onToggleSelect: (articleId: string) => void;
  onToggleSelectMany: (articleIds: string[]) => void;
  onClearSelection: () => void;
  onOpenClusterInDesk: (cluster: StoryCluster) => void;
  onOpenArticlesInDesk: (articleIds: string[]) => void;
  onRunPipelineForArticles: (articleIds: string[]) => Promise<void>;
  onRunSeparatePipelines: (articleIds: string[]) => Promise<void>;
  onDiscoverBrief: () => Promise<void>;
  isDiscovering: boolean;
  isLoading: boolean;
  isFetching: boolean;
  isRunningPipeline: boolean;
  onFetchNow: () => void;
}

const REGIONS: Array<Region | "All"> = ["All", "Global", "India"];
const HERO_IMAGE = "/src/assets/images/editorial_financial_district_1798385240418.jpg";

export function WireView({
  articles,
  clusters,
  stats,
  niche,
  region,
  category,
  search,
  onNicheChange,
  onRegionChange,
  onCategoryChange,
  onSearchChange,
  selectedIds,
  onToggleSelect,
  onToggleSelectMany,
  onClearSelection,
  onOpenClusterInDesk,
  onOpenArticlesInDesk,
  onRunPipelineForArticles,
  onRunSeparatePipelines,
  onDiscoverBrief,
  isDiscovering,
  isLoading,
  isFetching,
  isRunningPipeline,
  onFetchNow,
}: WireViewProps) {
  const [viewMode, setViewMode] = useState<"clusters" | "articles">("clusters");
  const [heroError, setHeroError] = useState(false);

  const todayFormatted = new Intl.DateTimeFormat("en-GB", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(new Date());

  const leadCluster = clusters[0] ?? null;

  return (
    <div className="space-y-10">
      {/* Broadsheet Masthead Split */}
      <section className="grid grid-cols-1 items-stretch gap-8 border-b border-rule pb-10 lg:grid-cols-12">
        <div className="flex flex-col justify-between gap-6 lg:col-span-7">
          <div className="space-y-4">
            <p className="text-xs font-medium text-ink-muted">
              {todayFormatted} <span aria-hidden="true">·</span> Finance, Technology &amp; Business{" "}
              <span aria-hidden="true">·</span> Auto-collect every {stats.intervalMinutes} min
            </p>
            <div className="space-y-2">
              <h1 className="font-sans text-[clamp(2.25rem,3.6vw,3.35rem)] font-semibold leading-[1.05] tracking-[0.14em] text-ink">
                POLYMATHISIAN
              </h1>
              <p className="font-serif text-lg italic text-cyan-accent">
                One Intelligence. Every Perspective.
              </p>
            </div>
            <p className="max-w-[62ch] text-[15px] leading-relaxed text-ink-muted">
              Live ingestion across {stats.feedsConfigured} approved sources with two-stage
              deduplication and story clustering. Dispatch niche research agents, run bounded
              fact-check revision loops, and approve reports for the public edition.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-1">
            {clusters.length > 0 ? (
              <button
                type="button"
                onClick={() => void onDiscoverBrief()}
                disabled={isDiscovering}
                className="inline-flex cursor-pointer items-center gap-2 rounded-md bg-lapis px-4 py-2.5 text-sm font-medium text-white whitespace-nowrap transition-colors hover:bg-lapis-hover disabled:cursor-not-allowed disabled:opacity-65"
              >
                {isDiscovering ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Sparkles className="h-4 w-4" />
                )}
                {isDiscovering ? "Briefing top cluster..." : "Auto-Brief Top Cluster"}
              </button>
            ) : (
              <button
                type="button"
                onClick={onFetchNow}
                disabled={isFetching}
                className="inline-flex cursor-pointer items-center gap-2 rounded-md bg-lapis px-4 py-2.5 text-sm font-medium text-white whitespace-nowrap transition-colors hover:bg-lapis-hover disabled:opacity-70"
              >
                {isFetching ? "Collecting RSS Feeds..." : "Run First Collection"}
              </button>
            )}
            {leadCluster && (
              <button
                type="button"
                onClick={() => onOpenClusterInDesk(leadCluster)}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-rule-strong bg-surface px-4 py-2.5 text-sm font-medium text-ink whitespace-nowrap hover:bg-paper"
              >
                <PenLine className="h-4 w-4" />
                Open Lead Cluster
              </button>
            )}
          </div>
        </div>

        <div className="lg:col-span-5">
          <div className="relative h-full min-h-[220px] overflow-hidden rounded-lg border border-rule bg-lapis">
            {!heroError ? (
              <img
                src={HERO_IMAGE}
                alt="Early morning view overlooking a financial district desk with folded broadsheet newspaper"
                referrerPolicy="no-referrer"
                onError={() => setHeroError(true)}
                className="h-full w-full object-cover object-center"
              />
            ) : (
              <div className="flex h-full w-full flex-col justify-end bg-gradient-to-br from-[#081224] via-[#0e1e36] to-[#132f4c] p-6 text-white">
                <p className="font-sans text-lg font-semibold tracking-[0.18em]">POLYMATHISIAN</p>
                <p className="mt-1 font-serif text-sm italic text-cyan-accent">
                  One Intelligence. Every Perspective.
                </p>
              </div>
            )}
            <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/20 to-transparent" />
            <div className="absolute inset-x-0 bottom-0 p-5 text-white">
              <p className="text-xs text-white/80">
                {stats.healthyFeeds} of {stats.feedsConfigured} feeds healthy · Last sweep{" "}
                {formatRelativeTime(stats.lastFetchAt)}
              </p>
              <p className="mt-1 font-serif text-lg leading-snug">
                3 specialist research agents feeding one fact-checked public edition.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Full-Width Quantitative Summary Strip (Tabular Numerals) */}
      <section className="grid grid-cols-2 gap-x-8 gap-y-6 border-b border-rule pb-8 md:grid-cols-4">
        <div>
          <p className="text-xs font-medium text-ink-muted">Story clusters</p>
          <p className="mt-1.5 font-mono text-3xl font-medium tracking-tight text-ink tabular-nums">
            {stats.totalClusters}
          </p>
          <p className="mt-1 text-xs text-ink-subtle tabular-nums">
            From {stats.totalArticles} archived articles
          </p>
        </div>
        <div>
          <p className="text-xs font-medium text-ink-muted">Coverage by niche</p>
          <p className="mt-1.5 font-mono text-3xl font-medium tracking-tight text-ink tabular-nums">
            {stats.financeCount + stats.techCount + stats.businessCount}
          </p>
          <p className="mt-1 text-xs text-ink-subtle tabular-nums">
            {stats.financeCount} Fin · {stats.techCount} Tech · {stats.businessCount} Biz
          </p>
        </div>
        <div>
          <p className="text-xs font-medium text-ink-muted">Editorial queue</p>
          <p className="mt-1.5 font-mono text-3xl font-medium tracking-tight text-ink tabular-nums">
            {stats.humanReviewCount}
          </p>
          <p className="mt-1 text-xs text-ink-subtle tabular-nums">
            {stats.publishedCount} published live
          </p>
        </div>
        <div>
          <p className="text-xs font-medium text-ink-muted">Source health</p>
          <p className="mt-1.5 font-mono text-3xl font-medium tracking-tight text-ink tabular-nums">
            {stats.healthyFeeds}/{stats.feedsConfigured}
          </p>
          <p className="mt-1 text-xs text-ink-subtle tabular-nums">
            Last run {formatRelativeTime(stats.lastFetchAt)}
          </p>
        </div>
      </section>

      {/* Filter & View Mode Toolbar */}
      <section className="space-y-4">
        <div className="flex flex-col justify-between gap-4 xl:flex-row xl:items-center">
          <div className="flex flex-wrap items-center gap-3">
            <div
              className="inline-flex items-center gap-1 rounded-md border border-rule bg-surface p-1"
              role="group"
              aria-label="Filter by niche"
            >
              {NICHE_OPTIONS.map((item) => (
                <button
                  key={item}
                  type="button"
                  onClick={() => onNicheChange(item)}
                  className={`cursor-pointer rounded px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                    niche === item
                      ? "bg-lapis text-white"
                      : "text-ink-muted hover:bg-paper hover:text-ink"
                  }`}
                >
                  {item}
                </button>
              ))}
            </div>

            <div
              className="inline-flex items-center gap-1 rounded-md border border-rule bg-surface p-1"
              role="group"
              aria-label="Filter by region"
            >
              {REGIONS.map((item) => (
                <button
                  key={item}
                  type="button"
                  onClick={() => onRegionChange(item)}
                  className={`cursor-pointer rounded px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                    region === item
                      ? "bg-lapis text-white"
                      : "text-ink-muted hover:bg-paper hover:text-ink"
                  }`}
                >
                  {item === "All" ? "All Regions" : item}
                </button>
              ))}
            </div>

            <select
              aria-label="Filter by category"
              value={category}
              onChange={(e) => onCategoryChange(e.target.value as Category | "All")}
              className="h-9 cursor-pointer rounded-md border border-rule bg-surface px-3 text-xs font-medium text-ink focus-visible:outline-2 focus-visible:outline-lapis"
            >
              {CATEGORY_OPTIONS.map((cat) => (
                <option key={cat} value={cat}>
                  {cat === "All" ? "All Categories" : cat}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="inline-flex items-center gap-1 rounded-md border border-rule bg-surface p-1">
              <button
                type="button"
                onClick={() => setViewMode("clusters")}
                className={`inline-flex cursor-pointer items-center gap-1.5 rounded px-3 py-1.5 text-xs font-medium whitespace-nowrap ${
                  viewMode === "clusters"
                    ? "bg-lapis text-white"
                    : "text-ink-muted hover:bg-paper hover:text-ink"
                }`}
              >
                <Layers className="h-3.5 w-3.5" />
                Clusters
              </button>
              <button
                type="button"
                onClick={() => setViewMode("articles")}
                className={`cursor-pointer rounded px-3 py-1.5 text-xs font-medium whitespace-nowrap ${
                  viewMode === "articles"
                    ? "bg-lapis text-white"
                    : "text-ink-muted hover:bg-paper hover:text-ink"
                }`}
              >
                All Items
              </button>
            </div>

            <div className="relative w-full sm:w-64">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-subtle" />
              <input
                type="search"
                value={search}
                onChange={(e) => onSearchChange(e.target.value)}
                placeholder="Search entity, Fed, AI..."
                aria-label="Search headlines and clusters"
                className="h-9 w-full rounded-md border border-rule bg-surface pl-9 pr-3 text-sm text-ink placeholder:text-ink-subtle focus-visible:outline-2 focus-visible:outline-lapis"
              />
            </div>
          </div>
        </div>

        {selectedIds.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-4 rounded-md border border-cyan-accent/35 bg-lapis-soft px-4 py-3">
            <p className="text-sm text-ink">
              <span className="font-mono font-semibold text-cyan-accent tabular-nums">
                {selectedIds.length}
              </span>{" "}
              {selectedIds.length === 1 ? "item selected" : "items selected"}
              {selectedIds.length > 1
                ? ` — runs separate pipelines for all ${Math.min(selectedIds.length, 15)} items in Approval List, or combine into 1 dossier.`
                : " — runs all 6 stages and sends to Approval List."}
            </p>
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={onClearSelection}
                className="inline-flex cursor-pointer items-center gap-1 text-xs font-medium text-ink-muted hover:text-ink"
              >
                <X className="h-3.5 w-3.5" />
                Clear
              </button>
              <button
                type="button"
                onClick={() => onOpenArticlesInDesk(selectedIds)}
                disabled={isRunningPipeline}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-rule-strong bg-surface px-3.5 py-1.5 text-xs font-medium text-ink whitespace-nowrap hover:bg-paper disabled:opacity-60"
              >
                <PenLine className="h-3.5 w-3.5" />
                Open in Desk
              </button>
              {selectedIds.length > 1 && (
                <button
                  type="button"
                  onClick={() => void onRunPipelineForArticles(selectedIds)}
                  disabled={isRunningPipeline}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-cyan-accent/50 bg-surface px-3.5 py-1.5 text-xs font-medium text-cyan-accent whitespace-nowrap hover:bg-paper disabled:opacity-60"
                >
                  <Layers className="h-3.5 w-3.5" />
                  Combine into 1 ({Math.min(selectedIds.length, 12)})
                </button>
              )}
              <button
                type="button"
                onClick={() =>
                  void (selectedIds.length > 1
                    ? onRunSeparatePipelines(selectedIds)
                    : onRunPipelineForArticles(selectedIds))
                }
                disabled={isRunningPipeline}
                className="inline-flex cursor-pointer items-center gap-2 rounded-md bg-lapis px-3.5 py-1.5 text-xs font-medium text-white whitespace-nowrap hover:bg-lapis-hover disabled:opacity-60"
              >
                {isRunningPipeline ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Play className="h-3.5 w-3.5" />
                )}
                {isRunningPipeline
                  ? "Running pipeline..."
                  : selectedIds.length > 1
                  ? `Run All Pipelines (${Math.min(selectedIds.length, 15)})`
                  : "Run Full Pipeline"}
              </button>
            </div>
          </div>
        )}
      </section>

      {/* Content */}
      {isLoading ? (
        <div className="space-y-3">
          {[1, 2, 3, 4].map((n) => (
            <div key={n} className="h-24 animate-pulse rounded-md border border-rule bg-surface" />
          ))}
        </div>
      ) : viewMode === "clusters" ? (
        clusters.length === 0 ? (
          <EmptyWire
            hasData={stats.totalArticles > 0}
            isFetching={isFetching}
            onFetchNow={onFetchNow}
            onReset={() => {
              onNicheChange("All");
              onRegionChange("All");
              onCategoryChange("All");
              onSearchChange("");
            }}
          />
        ) : (
          <section className="space-y-3">
            <div className="flex flex-wrap items-baseline justify-between gap-4 border-b border-rule pb-3">
              <h2 className="font-serif text-xl font-semibold text-ink">
                Ranked Story Clusters
              </h2>
              <div className="flex items-center gap-4 text-xs">
                <button
                  type="button"
                  onClick={() =>
                    onToggleSelectMany(
                      clusters.slice(0, 3).map((c) => c.leadArticleId)
                    )
                  }
                  className="cursor-pointer font-medium text-cyan-accent hover:text-ink"
                >
                  Select top 3
                </button>
                <p className="text-ink-muted tabular-nums">
                  Showing {clusters.length} deduplicated events
                </p>
              </div>
            </div>

            <div className="divide-y divide-rule rounded-lg border border-rule bg-surface">
              {clusters.map((cluster) => {
                const selected = selectedIds.includes(cluster.leadArticleId);
                return (
                <article
                  key={cluster.id}
                  className={`grid grid-cols-1 gap-4 px-5 py-5 transition-colors hover:bg-paper/55 lg:grid-cols-12 lg:items-center ${
                    selected ? "bg-lapis-soft/55" : ""
                  }`}
                >
                  <div className="flex min-w-0 items-start gap-3 lg:col-span-7">
                    <button
                      type="button"
                      onClick={() => onToggleSelect(cluster.leadArticleId)}
                      aria-label={selected ? "Deselect cluster" : "Select cluster for pipeline"}
                      className={`mt-1 flex h-4 w-4 shrink-0 cursor-pointer items-center justify-center rounded border transition-colors ${
                        selected
                          ? "border-cyan-accent bg-lapis text-white"
                          : "border-rule-strong bg-surface text-transparent hover:border-cyan-accent"
                      }`}
                    >
                      <Check className="h-3 w-3" />
                    </button>
                    <div className="min-w-0 space-y-1.5">
                    <p className="text-xs text-ink-muted">
                      {cluster.niche} <span aria-hidden="true">·</span> {cluster.region}{" "}
                      <span aria-hidden="true">·</span> {cluster.category}
                      {cluster.briefedStoryId && (
                        <>
                          {" "}
                          <span aria-hidden="true">·</span>{" "}
                          <span className="font-semibold text-forest-text">Briefed</span>
                        </>
                      )}
                    </p>
                    <h3 className="font-serif text-lg font-semibold leading-snug text-ink">
                      <button
                        type="button"
                        onClick={() => onOpenClusterInDesk(cluster)}
                        className="cursor-pointer text-left transition-colors hover:text-cyan-accent"
                      >
                        {cluster.leadTitle}
                      </button>
                    </h3>
                    <p className="text-xs text-ink-subtle">
                      Sources: {cluster.uniquePublishers.slice(0, 4).join(", ")}
                      {cluster.uniquePublishers.length > 4
                        ? ` +${cluster.uniquePublishers.length - 4} more`
                        : ""}
                      {cluster.entities.length > 0 && ` · Entities: ${cluster.entities.join(", ")}`}
                    </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-6 text-xs lg:col-span-3">
                    <div>
                      <p className="text-ink-subtle">Rank score</p>
                      <p className="font-mono text-sm font-semibold text-ink tabular-nums">
                        {cluster.newsworthinessScore}/100
                      </p>
                    </div>
                    <div>
                      <p className="text-ink-subtle">Corroboration</p>
                      <p className="font-mono text-sm font-medium text-ink tabular-nums">
                        {cluster.sourceCount} {cluster.sourceCount === 1 ? "source" : "sources"}
                      </p>
                    </div>
                    <div>
                      <p className="text-ink-subtle">Updated</p>
                      <p className="font-mono text-xs text-ink-muted tabular-nums">
                        {formatRelativeTime(cluster.latestAt)}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center lg:col-span-2 lg:justify-end">
                    <button
                      type="button"
                      onClick={() => onOpenClusterInDesk(cluster)}
                      className="cursor-pointer rounded-md border border-rule-strong bg-surface px-3.5 py-2 text-xs font-medium text-ink whitespace-nowrap hover:border-lapis hover:text-cyan-accent"
                    >
                      {cluster.briefedStoryId ? "Open dossier" : "Assign to Desk"}
                    </button>
                  </div>
                </article>
              );})}
            </div>
          </section>
        )
      ) : articles.length === 0 ? (
        <EmptyWire
          hasData={stats.totalArticles > 0}
          isFetching={isFetching}
          onFetchNow={onFetchNow}
          onReset={() => {
            onNicheChange("All");
            onRegionChange("All");
            onCategoryChange("All");
            onSearchChange("");
          }}
        />
      ) : (
        <section className="space-y-3">
          <div className="flex flex-wrap items-baseline justify-between gap-4 border-b border-rule pb-3">
            <h2 className="font-serif text-xl font-semibold text-ink">All Ingested Snapshots</h2>
            <div className="flex items-center gap-4 text-xs">
              <button
                type="button"
                onClick={() => onToggleSelectMany(articles.slice(0, 3).map((a) => a.id))}
                className="cursor-pointer font-medium text-cyan-accent hover:text-ink"
              >
                Select top 3
              </button>
              <p className="text-ink-muted tabular-nums">
                Showing {articles.length} of {stats.totalArticles} stored articles
              </p>
            </div>
          </div>
          <div className="divide-y divide-rule rounded-lg border border-rule bg-surface">
            {articles.map((article) => {
              const selected = selectedIds.includes(article.id);
              return (
                <article
                  key={article.id}
                  className={`grid grid-cols-1 gap-4 px-5 py-4 transition-colors hover:bg-paper/60 lg:grid-cols-12 lg:items-start ${
                    selected ? "bg-lapis-soft/60" : ""
                  }`}
                >
                  <div className="flex items-start gap-3 lg:col-span-7">
                    <button
                      type="button"
                      onClick={() => onToggleSelect(article.id)}
                      aria-label={selected ? "Deselect source" : "Select source snapshot"}
                      className={`mt-1 flex h-4 w-4 shrink-0 cursor-pointer items-center justify-center rounded border transition-colors ${
                        selected
                          ? "border-lapis bg-lapis text-white"
                          : "border-rule-strong bg-surface text-transparent hover:border-lapis"
                      }`}
                    >
                      <Check className="h-3 w-3" />
                    </button>
                    <div className="min-w-0 space-y-1">
                      <h3 className="text-[15px] font-semibold leading-snug text-ink">
                        <a
                          href={article.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="hover:text-cyan-accent"
                        >
                          {article.title}
                        </a>
                      </h3>
                      {article.summary && (
                        <p className="line-clamp-2 text-[13px] leading-relaxed text-ink-muted">
                          {article.summary}
                        </p>
                      )}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-ink-muted lg:col-span-3 lg:flex-col lg:items-start">
                    <span className="font-medium text-ink">{article.source}</span>
                    <span>
                      {article.niche} · {article.region} · {article.category}
                    </span>
                    <span className="font-mono text-ink-subtle tabular-nums">
                      {formatUtcTimestamp(article.publishedAt)}
                    </span>
                  </div>
                  <div className="flex items-center gap-4 lg:col-span-2 lg:justify-end">
                    <button
                      type="button"
                      onClick={() => onOpenArticlesInDesk([article.id])}
                      className="cursor-pointer text-xs font-medium text-cyan-accent whitespace-nowrap hover:text-ink"
                    >
                      Open in Desk
                    </button>
                    <a
                      href={article.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-xs font-medium text-ink-muted whitespace-nowrap hover:text-ink"
                    >
                      Open
                      <ArrowUpRight className="h-3.5 w-3.5" />
                    </a>
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}

function EmptyWire({
  hasData,
  isFetching,
  onFetchNow,
  onReset,
}: {
  hasData: boolean;
  isFetching: boolean;
  onFetchNow: () => void;
  onReset: () => void;
}) {
  return (
    <div className="rounded-lg border border-rule bg-surface px-6 py-16 text-center">
      <h2 className="font-serif text-2xl font-medium text-ink">No matching stories found</h2>
      <p className="mx-auto mt-2 max-w-md text-sm text-ink-muted">
        {hasData
          ? "Adjust your niche, region, category, or search filters to view other collected events."
          : "The initial multi-niche RSS collection is underway. Run a manual sweep to populate the wire."}
      </p>
      <div className="mt-6 flex items-center justify-center gap-3">
        {hasData ? (
          <button
            type="button"
            onClick={onReset}
            className="cursor-pointer rounded-md border border-rule-strong bg-surface px-4 py-2 text-xs font-medium text-ink hover:bg-paper"
          >
            Reset filters
          </button>
        ) : (
          <button
            type="button"
            onClick={onFetchNow}
            disabled={isFetching}
            className="cursor-pointer rounded-md bg-lapis px-4 py-2 text-xs font-medium text-white hover:bg-lapis-hover disabled:opacity-70"
          >
            {isFetching ? "Fetching..." : "Fetch news now"}
          </button>
        )}
      </div>
    </div>
  );
}
