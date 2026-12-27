import { useEffect, useState } from "react";
import {
  AlertCircle,
  ArrowLeft,
  ArrowUpRight,
  Check,
  Copy,
  Download,
  Eye,
  Loader2,
  Play,
  Trash2,
} from "lucide-react";
import type { StoryCluster, StoryRecord, StoryStatus } from "../lib/types";
import type { AgentStage } from "../lib/api";
import {
  buildNewsArticleJsonLd,
  exportStoryAsMarkdown,
  formatStoryStatusLabel,
  formatUtcTimestamp,
  statusColorClass,
} from "../lib/format";

interface DeskViewProps {
  activeStory: StoryRecord | null;
  stories: StoryRecord[];
  clusters: StoryCluster[];
  onSelectStory: (storyId: string) => void;
  onOpenCluster: (cluster: StoryCluster) => Promise<void>;
  onRunAgent: (storyId: string, agent: AgentStage, customAngle?: string) => Promise<void>;
  onTransition: (storyId: string, status: StoryStatus, note: string) => Promise<void>;
  onDeleteStory: (storyId: string) => Promise<void>;
  runningAgent: AgentStage | null;
  transitioningStoryId: string | null;
  transitioningStatus: StoryStatus | null;
  error: string | null;
}

type DeskTab = "article" | "research" | "ranking" | "factcheck" | "seo" | "qa";

const STAGES: Array<{ id: DeskTab; stage: AgentStage; num: string; label: string }> = [
  { id: "research", stage: "research", num: "01", label: "Research" },
  { id: "ranking", stage: "editor_rank", num: "02", label: "Rank" },
  { id: "article", stage: "journalist", num: "03", label: "Draft" },
  { id: "factcheck", stage: "factcheck", num: "04", label: "Verify" },
  { id: "seo", stage: "seo", num: "05", label: "SEO" },
  { id: "qa", stage: "editor_qa", num: "06", label: "Editor QA" },
];

export function DeskView({
  activeStory,
  stories,
  clusters,
  onSelectStory,
  onOpenCluster,
  onRunAgent,
  onTransition,
  onDeleteStory,
  runningAgent,
  transitioningStoryId,
  transitioningStatus,
  error,
}: DeskViewProps) {
  const [tab, setTab] = useState<DeskTab>("article");
  const [customAngle, setCustomAngle] = useState("");
  const [editorNote, setEditorNote] = useState("");
  const [copied, setCopied] = useState(false);
  const [previewMode, setPreviewMode] = useState(false);

  useEffect(() => {
    setPreviewMode(false);
    if (activeStory) {
      setCustomAngle(activeStory.customAngle || "");
      setEditorNote(activeStory.humanNotes || "");
      if (activeStory.article) setTab("article");
      else if (activeStory.editorRanking) setTab("ranking");
      else if (activeStory.research) setTab("research");
      else setTab("research");
    }
  }, [activeStory?.id]);

  const stageDone = (id: DeskTab): boolean => {
    if (!activeStory) return false;
    switch (id) {
      case "research":
        return Boolean(activeStory.research);
      case "ranking":
        return Boolean(activeStory.editorRanking);
      case "article":
        return Boolean(activeStory.article);
      case "factcheck":
        return Boolean(activeStory.factCheck);
      case "seo":
        return Boolean(activeStory.seo);
      case "qa":
        return Boolean(activeStory.editorQa);
    }
  };

  const handleCopy = async () => {
    if (!activeStory) return;
    await navigator.clipboard.writeText(exportStoryAsMarkdown(activeStory));
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const handleDownload = () => {
    if (!activeStory) return;
    const blob = new Blob([exportStoryAsMarkdown(activeStory)], {
      type: "text/markdown;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${activeStory.seo?.slug || activeStory.id}.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (!activeStory) {
    return (
      <div className="space-y-8">
        <div className="border-b border-rule pb-8">
          <p className="text-xs font-medium text-ink-muted">
            Editorial Desk · 6-Stage FSM Pipeline
          </p>
          <h1 className="mt-2 font-serif text-3xl font-semibold text-ink">
            Select a Story Dossier
          </h1>
          <p className="mt-2 max-w-[65ch] text-[15px] leading-relaxed text-ink-muted">
            Open an active dossier or assign any deduplicated story cluster from the wire to run the
            Research, Editor Ranker, Journalist, Snapshot Fact-Checker, SEO, and QA agents.
          </p>
        </div>

        {stories.length > 0 && (
          <section className="space-y-3">
            <h2 className="font-serif text-xl font-semibold text-ink">Recent Dossiers</h2>
            <div className="divide-y divide-rule rounded-lg border border-rule bg-surface">
              {stories.slice(0, 6).map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => onSelectStory(s.id)}
                  className="flex w-full cursor-pointer flex-col justify-between gap-2 px-5 py-4 text-left hover:bg-paper/60 sm:flex-row sm:items-center"
                >
                  <div>
                    <p className="text-[15px] font-semibold text-ink">
                      {s.article?.headline || s.topicTitle}
                    </p>
                    <p className="mt-0.5 text-xs text-ink-muted">
                      {s.niche} · {s.region} · {formatStoryStatusLabel(s.status)}
                    </p>
                  </div>
                  <span className="font-mono text-xs text-ink-subtle tabular-nums">
                    {formatUtcTimestamp(s.updatedAt)}
                  </span>
                </button>
              ))}
            </div>
          </section>
        )}

        <section className="space-y-3">
          <h2 className="font-serif text-xl font-semibold text-ink">Top Unbriefed Clusters</h2>
          <div className="divide-y divide-rule rounded-lg border border-rule bg-surface">
            {clusters.slice(0, 5).map((c) => (
              <div
                key={c.id}
                className="flex flex-col justify-between gap-3 px-5 py-4 sm:flex-row sm:items-center"
              >
                <div className="min-w-0">
                  <p className="text-[15px] font-medium text-ink">{c.leadTitle}</p>
                  <p className="mt-0.5 text-xs text-ink-muted">
                    {c.niche} · {c.region} · {c.sourceCount} source(s) · score{" "}
                    <span className="font-mono tabular-nums">{c.newsworthinessScore}</span>
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void onOpenCluster(c)}
                  className="cursor-pointer rounded-md bg-lapis px-3.5 py-2 text-xs font-medium text-white whitespace-nowrap shrink-0 hover:bg-lapis-hover"
                >
                  Assign cluster
                </button>
              </div>
            ))}
          </div>
        </section>
      </div>
    );
  }

  if (previewMode && activeStory.article) {
    return (
      <div className="space-y-8">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-rule pb-4">
          <button
            type="button"
            onClick={() => setPreviewMode(false)}
            className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-medium text-ink-muted hover:text-ink"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to Editorial Desk
          </button>
          <div className="flex items-center gap-3">
            <span className="text-xs text-amber-ink">
              Reader Preview ({formatStoryStatusLabel(activeStory.status)})
            </span>
            {activeStory.status !== "published" && activeStory.status !== "updated" ? (
              <button
                type="button"
                disabled={transitioningStoryId === activeStory.id}
                onClick={async () => {
                  await onTransition(activeStory.id, "published", editorNote);
                  setPreviewMode(false);
                }}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-md bg-forest px-3.5 py-1.5 text-xs font-medium text-white hover:opacity-90 disabled:opacity-60"
              >
                {transitioningStoryId === activeStory.id && transitioningStatus === "published" ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    Publishing...
                  </>
                ) : (
                  "Approve & Publish"
                )}
              </button>
            ) : (
              <span className="inline-flex items-center gap-1 text-xs font-semibold text-forest-text">
                <Check className="h-3.5 w-3.5" />
                Published
              </span>
            )}
          </div>
        </div>

        <article className="mx-auto max-w-[740px] space-y-6 rounded-lg border border-rule bg-surface px-6 py-10 sm:px-10">
          <header className="space-y-3 border-b border-rule pb-6">
            <p className="text-xs font-medium text-cyan-accent">
              {activeStory.niche} <span aria-hidden="true">·</span> {activeStory.region}{" "}
              <span aria-hidden="true">·</span> {activeStory.category}
            </p>
            <h1 className="font-serif text-[clamp(1.9rem,3vw,2.65rem)] font-semibold leading-[1.12] text-ink">
              {activeStory.article.headline}
            </h1>
            <p className="text-base leading-relaxed text-ink-muted">
              {activeStory.article.deck}
            </p>
            <p className="text-xs text-ink-subtle tabular-nums">
              {activeStory.article.byline} ·{" "}
              {formatUtcTimestamp(activeStory.publishedAt || activeStory.updatedAt)}
            </p>
          </header>

          <div className="space-y-5 text-[16px] leading-[1.8] text-ink">
            {activeStory.article.bodyParagraphs.map((para, idx) => (
              <p key={idx} className={idx === 0 ? "editorial-dropcap" : ""}>
                {para}
              </p>
            ))}
          </div>

          {activeStory.article.pullQuote && (
            <blockquote className="my-8 border-y border-rule py-6 text-center font-serif text-2xl italic leading-snug text-ink">
              “{activeStory.article.pullQuote}”
            </blockquote>
          )}

          {activeStory.article.keyTakeaways.length > 0 && (
            <section className="border-t border-rule pt-6">
              <h2 className="font-serif text-lg font-semibold text-ink">Key Takeaways</h2>
              <ul className="mt-3 space-y-2 text-sm leading-relaxed text-ink-muted">
                {activeStory.article.keyTakeaways.map((t, i) => (
                  <li key={i}>— {t}</li>
                ))}
              </ul>
            </section>
          )}

          <section className="space-y-3 border-t border-rule pt-6">
            <div>
              <h2 className="font-serif text-lg font-semibold text-ink">
                Sources &amp; Further Reading ({activeStory.sourceSnapshots.length})
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-ink-subtle">
                This report is an original synthesis written independently by POLYMATHISIAN based on
                the primary releases and reporting linked below. All credit for original reporting
                belongs to the respective publishers.
              </p>
            </div>
            <ul className="divide-y divide-rule text-sm">
              {activeStory.sourceSnapshots.map((s, idx) => (
                <li key={s.id} className="space-y-1.5 py-3.5 first:pt-2 last:pb-0">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <span className="text-xs font-medium text-ink-muted">
                      {idx + 1}. {s.source} · {s.region} · {s.niche}
                    </span>
                    <span className="font-mono text-[11px] text-ink-subtle tabular-nums">
                      {formatUtcTimestamp(s.publishedAt)}
                    </span>
                  </div>
                  <a
                    href={s.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-start gap-1.5 font-medium leading-snug text-ink transition-colors hover:text-cyan-accent"
                  >
                    <span>{s.title}</span>
                    <ArrowUpRight className="mt-0.5 h-3.5 w-3.5 shrink-0 text-cyan-accent" />
                  </a>
                  <div>
                    <a
                      href={s.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-xs font-medium text-cyan-accent hover:text-ink"
                    >
                      Read original reporting at {s.source}
                      <ArrowUpRight className="h-3 w-3" />
                    </a>
                  </div>
                </li>
              ))}
            </ul>
          </section>

          <footer className="border-t border-rule pt-5 text-xs text-ink-subtle">
            {activeStory.editorQa?.disclosureLine ||
              "Original editorial synthesis prepared with editorial review and source attribution. Informational reporting only — not financial advice."}
          </footer>
        </article>
      </div>
    );
  }

  return (
    <div className="space-y-8">
      {/* Header */}
      <section className="flex flex-col justify-between gap-6 border-b border-rule pb-8 lg:flex-row lg:items-end">
        <div className="min-w-0 space-y-2">
          <p className="text-xs font-medium text-ink-muted">
            {activeStory.niche} · {activeStory.region} · {activeStory.category} ·{" "}
            <span className={`font-semibold ${statusColorClass(activeStory.status)}`}>
              {formatStoryStatusLabel(activeStory.status)}
            </span>
            {activeStory.revisionCount > 0 && (
              <span className="font-mono tabular-nums">
                {" "}
                · auto-rev {activeStory.revisionCount}/{activeStory.maxRevisions}
              </span>
            )}
          </p>
          <h1 className="font-serif text-[clamp(1.7rem,2.6vw,2.4rem)] font-semibold leading-tight text-ink">
            {activeStory.article?.headline || activeStory.topicTitle}
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          <button
            type="button"
            disabled={runningAgent !== null}
            onClick={() => void onRunAgent(activeStory.id, "pipeline", customAngle)}
            className="inline-flex cursor-pointer items-center gap-2 rounded-md bg-lapis px-4 py-2.5 text-xs font-medium text-white whitespace-nowrap hover:bg-lapis-hover disabled:opacity-65"
          >
            {runningAgent === "pipeline" ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Play className="h-3.5 w-3.5" />
            )}
            {runningAgent === "pipeline" ? "Running autonomous pipeline..." : "Run full pipeline"}
          </button>

          {activeStory.article && (
            <>
              <button
                type="button"
                onClick={() => setPreviewMode(true)}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-cyan-accent/40 bg-lapis-soft px-3.5 py-2.5 text-xs font-medium text-cyan-accent whitespace-nowrap hover:opacity-90"
              >
                <Eye className="h-3.5 w-3.5" />
                Preview as Reader
              </button>
              <button
                type="button"
                onClick={() => void handleCopy()}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-rule-strong bg-surface px-3.5 py-2.5 text-xs font-medium text-ink whitespace-nowrap hover:bg-paper"
              >
                {copied ? <Check className="h-3.5 w-3.5 text-forest-text" /> : <Copy className="h-3.5 w-3.5" />}
                {copied ? "Copied" : "Copy"}
              </button>
              <button
                type="button"
                onClick={handleDownload}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-rule-strong bg-surface px-3.5 py-2.5 text-xs font-medium text-ink whitespace-nowrap hover:bg-paper"
              >
                <Download className="h-3.5 w-3.5" />
                Export .md
              </button>
            </>
          )}
        </div>
      </section>

      {error && (
        <div
          role="alert"
          className="flex items-start gap-3 rounded-md border border-crimson/25 bg-crimson-soft px-4 py-3 text-sm text-crimson"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <p>{error}</p>
        </div>
      )}

      <div className="grid grid-cols-1 gap-8 lg:grid-cols-12">
        {/* Main Workbench */}
        <div className="space-y-6 lg:col-span-8">
          <div className="space-y-1.5">
            <label htmlFor="desk-angle" className="block text-xs font-medium text-ink-muted">
              Editorial angle / assignment guidance (optional)
            </label>
            <input
              id="desk-angle"
              type="text"
              value={customAngle}
              onChange={(e) => setCustomAngle(e.target.value)}
              placeholder="e.g. Highlight Indian regulatory exposure and cross-border supply chain impact"
              className="w-full rounded-md border border-rule bg-surface px-3.5 py-2 text-sm text-ink placeholder:text-ink-subtle focus-visible:outline-2 focus-visible:outline-lapis"
            />
          </div>

          <div
            className="flex flex-wrap items-center gap-1 rounded-md border border-rule bg-surface p-1"
            role="tablist"
            aria-label="Editorial agent stages"
          >
            {STAGES.map((st) => {
              const active = tab === st.id;
              const done = stageDone(st.id);
              return (
                <button
                  key={st.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setTab(st.id)}
                  className={`inline-flex flex-1 cursor-pointer items-center justify-center gap-1.5 rounded px-2.5 py-2 text-xs font-medium whitespace-nowrap transition-colors ${
                    active ? "bg-lapis text-white" : "text-ink-muted hover:bg-paper hover:text-ink"
                  }`}
                >
                  <span className="font-mono opacity-75">{st.num}</span>
                  <span>{st.label}</span>
                  {done && <Check className={`h-3 w-3 ${active ? "text-white" : "text-forest-text"}`} />}
                </button>
              );
            })}
          </div>

          <div className="min-h-[440px] rounded-lg border border-rule bg-surface p-6 lg:p-8">
            {tab === "research" && (
              <div className="space-y-6">
                <StageHeader
                  title="Specialist Research Brief"
                  subtitle={`Assigned to ${activeStory.niche} Research Agent (fenced untrusted-source input)`}
                  buttonLabel={activeStory.research ? "Re-run Research" : "Run Research"}
                  busy={runningAgent === "research"}
                  disabled={runningAgent !== null}
                  onAction={() => void onRunAgent(activeStory.id, "research", customAngle)}
                />
                {activeStory.research ? (
                  <div className="space-y-5">
                    <p className="text-xs font-medium text-ink-muted">
                      Confidence: <span className="capitalize text-ink">{activeStory.research.confidenceLevel}</span> · Angle: {activeStory.research.storyAngle}
                    </p>
                    <p className="max-w-[68ch] text-[15px] leading-relaxed text-ink">
                      {activeStory.research.briefSummary}
                    </p>
                    <div className="grid grid-cols-1 gap-6 border-t border-rule pt-5 md:grid-cols-2">
                      <BulletList title="Verified Key Facts" items={activeStory.research.keyFacts} />
                      <BulletList title="Timeline" items={activeStory.research.timeline} />
                    </div>
                    <div className="border-t border-rule pt-4">
                      <h3 className="text-xs font-semibold text-ink">Entities</h3>
                      <p className="mt-1.5 text-sm text-ink-muted">
                        {activeStory.research.entities.join(" · ")}
                      </p>
                    </div>
                    {activeStory.research.informationGaps.length > 0 && (
                      <div className="border-t border-rule pt-4">
                        <BulletList
                          title="Information Gaps"
                          items={activeStory.research.informationGaps}
                          accent="amber"
                        />
                      </div>
                    )}
                  </div>
                ) : (
                  <EmptyStage text="Run the niche Research Agent to extract verified facts, entities, timeline markers, and coverage gaps from the clustered source snapshots." />
                )}
              </div>
            )}

            {tab === "ranking" && (
              <div className="space-y-6">
                <StageHeader
                  title="Chief Editor Ranking & Selection"
                  subtitle={`Cluster baseline score: ${activeStory.newsworthinessScore}/100`}
                  buttonLabel={activeStory.editorRanking ? "Re-run Ranking" : "Run Ranking"}
                  busy={runningAgent === "editor_rank"}
                  disabled={runningAgent !== null}
                  onAction={() => void onRunAgent(activeStory.id, "editor_rank", customAngle)}
                />
                {activeStory.editorRanking ? (
                  <div className="space-y-5">
                    <p className="text-xs font-semibold text-ink">
                      Priority Tier:{" "}
                      <span className="uppercase text-cyan-accent">
                        {activeStory.editorRanking.priorityTier}
                      </span>{" "}
                      · Selected: {activeStory.editorRanking.selected ? "Yes" : "No"}
                    </p>
                    <p className="text-[15px] leading-relaxed text-ink">
                      {activeStory.editorRanking.rankingRationale}
                    </p>
                    <div className="border-t border-rule pt-4">
                      <h3 className="text-xs font-semibold text-ink">Target Audience &amp; Balance</h3>
                      <p className="mt-1.5 text-sm text-ink-muted">
                        {activeStory.editorRanking.targetAudience} —{" "}
                        {activeStory.editorRanking.coverageBalanceNote}
                      </p>
                    </div>
                    <div className="border-t border-rule pt-4">
                      <BulletList
                        title="Assignment Instructions"
                        items={activeStory.editorRanking.editorialInstructions}
                      />
                    </div>
                  </div>
                ) : (
                  <EmptyStage text="Run Chief Editor ranking to evaluate newsworthiness, target audience, and journalist assignment directives." />
                )}
              </div>
            )}

            {tab === "article" && (
              <div className="space-y-6">
                <StageHeader
                  title="Article Draft"
                  subtitle="Original broadsheet prose with inline publisher attribution and quote policy."
                  buttonLabel={activeStory.article ? "Redraft Article" : "Run Journalist"}
                  busy={runningAgent === "journalist"}
                  disabled={runningAgent !== null}
                  onAction={() => void onRunAgent(activeStory.id, "journalist", customAngle)}
                />
                {activeStory.article ? (
                  <article className="mx-auto max-w-[66ch] space-y-5 pt-2">
                    <header className="space-y-2.5 border-b border-rule pb-5">
                      <p className="text-xs font-medium text-cyan-accent">{activeStory.article.kicker}</p>
                      <h3 className="font-serif text-[clamp(1.65rem,2.6vw,2.2rem)] font-semibold leading-[1.15] text-ink">
                        {activeStory.article.headline}
                      </h3>
                      <p className="text-base leading-relaxed text-ink-muted">
                        {activeStory.article.deck}
                      </p>
                      <p className="text-xs text-ink-subtle">{activeStory.article.byline}</p>
                    </header>

                    <div className="space-y-4 text-[15.5px] leading-[1.78] text-ink">
                      {activeStory.article.bodyParagraphs.map((para, i) => (
                        <p key={i} className={i === 0 ? "editorial-dropcap" : ""}>
                          {para}
                        </p>
                      ))}
                    </div>

                    {activeStory.article.pullQuote && (
                      <blockquote className="my-6 border-y border-rule py-5 text-center font-serif text-xl italic leading-snug text-ink">
                        “{activeStory.article.pullQuote}”
                      </blockquote>
                    )}

                    <div className="grid grid-cols-1 gap-6 border-t border-rule pt-5 md:grid-cols-2">
                      <BulletList
                        title="Global Implications"
                        items={activeStory.article.globalImplications}
                      />
                      <BulletList
                        title="India Implications"
                        items={activeStory.article.indiaImplications}
                      />
                    </div>
                  </article>
                ) : (
                  <EmptyStage text="Run the Journalist Agent or the full autonomous pipeline to generate an attributed broadsheet draft." />
                )}
              </div>
            )}

            {tab === "factcheck" && (
              <div className="space-y-6">
                <StageHeader
                  title="Snapshot-Grounded Fact-Check"
                  subtitle="Every atomic claim maps to a stored source ID and verbatim excerpt."
                  buttonLabel={activeStory.factCheck ? "Re-run Audit" : "Run Fact-Checker"}
                  busy={runningAgent === "factcheck"}
                  disabled={runningAgent !== null || !activeStory.article}
                  onAction={() => void onRunAgent(activeStory.id, "factcheck", customAngle)}
                />
                {activeStory.factCheck ? (
                  <div className="space-y-5">
                    <p className="text-xs font-semibold text-ink">
                      Assessment:{" "}
                      <span
                        className={
                          activeStory.factCheck.overallAssessment === "pass"
                            ? "text-forest-text"
                            : activeStory.factCheck.overallAssessment === "caution"
                            ? "text-amber-ink"
                            : "text-crimson"
                        }
                      >
                        {activeStory.factCheck.overallAssessment.toUpperCase()}
                      </span>{" "}
                      <span className="font-mono font-normal text-ink-muted tabular-nums">
                        · {activeStory.factCheck.supportedCount} supported ·{" "}
                        {activeStory.factCheck.unverifiedCount} unverified
                      </span>
                    </p>
                    <p className="text-sm text-ink-muted">{activeStory.factCheck.summary}</p>
                    <div className="divide-y divide-rule border-t border-rule">
                      {activeStory.factCheck.claims.map((c, idx) => (
                        <div key={idx} className="space-y-1.5 py-4">
                          <div className="flex flex-wrap items-baseline justify-between gap-2">
                            <p className="text-sm font-medium text-ink">{c.claim}</p>
                            <span
                              className={`text-xs font-semibold ${
                                c.verdict === "supported"
                                  ? "text-forest-text"
                                  : c.verdict === "partially_supported"
                                  ? "text-amber-ink"
                                  : "text-crimson"
                              }`}
                            >
                              {c.verdict.replace("_", " ")}
                            </span>
                          </div>
                          {c.evidenceExcerpt && (
                            <p className="font-serif text-xs italic text-ink-muted">
                              “{c.evidenceExcerpt}”
                            </p>
                          )}
                          <p className="text-xs text-ink-subtle">
                            {c.evidenceNote} · Ref: {c.sourceRef} ({c.sourceId})
                          </p>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : (
                  <EmptyStage text="Draft an article first, then run the Fact-Checker to verify atomic claims against immutable source snapshots." />
                )}
              </div>
            )}

            {tab === "seo" && (
              <div className="space-y-6">
                <StageHeader
                  title="SEO & Distribution Package"
                  subtitle="Generated via fast low-cost tier (gemini-3.5-flash-lite)."
                  buttonLabel={activeStory.seo ? "Regenerate SEO" : "Run SEO Agent"}
                  busy={runningAgent === "seo"}
                  disabled={runningAgent !== null || !activeStory.article}
                  onAction={() => void onRunAgent(activeStory.id, "seo", customAngle)}
                />
                {activeStory.seo ? (
                  <div className="space-y-5">
                    <dl className="divide-y divide-rule text-sm">
                      <div className="py-3">
                        <dt className="text-xs font-medium text-ink-subtle">SEO Title</dt>
                        <dd className="mt-1 font-medium text-ink">{activeStory.seo.seoTitle}</dd>
                      </div>
                      <div className="py-3">
                        <dt className="text-xs font-medium text-ink-subtle">Canonical Slug</dt>
                        <dd className="mt-1 font-mono text-xs text-cyan-accent">/{activeStory.seo.slug}</dd>
                      </div>
                      <div className="py-3">
                        <dt className="text-xs font-medium text-ink-subtle">Meta Description</dt>
                        <dd className="mt-1 text-ink-muted">{activeStory.seo.metaDescription}</dd>
                      </div>
                      <div className="py-3">
                        <dt className="text-xs font-medium text-ink-subtle">Social Excerpt</dt>
                        <dd className="mt-1 text-ink-muted">{activeStory.seo.socialExcerpt}</dd>
                      </div>
                      <div className="py-3">
                        <dt className="text-xs font-medium text-ink-subtle">Keywords</dt>
                        <dd className="mt-1 text-xs text-ink-muted">
                          {activeStory.seo.keywords.join(" · ")}
                        </dd>
                      </div>
                    </dl>
                    <div>
                      <p className="mb-2 text-xs font-semibold text-ink">NewsArticle JSON-LD</p>
                      <pre className="overflow-x-auto rounded-md border border-rule bg-paper p-3 font-mono text-[11px] leading-relaxed text-ink">
                        <code>{buildNewsArticleJsonLd(activeStory)}</code>
                      </pre>
                    </div>
                  </div>
                ) : (
                  <EmptyStage text="Run the SEO Agent after drafting to generate slug, meta description, keywords, and NewsArticle structured data." />
                )}
              </div>
            )}

            {tab === "qa" && (
              <div className="space-y-6">
                <StageHeader
                  title="Chief Editor Final QA"
                  subtitle="Final automated compliance and readiness gate prior to human publication."
                  buttonLabel={activeStory.editorQa ? "Re-run QA" : "Run Editor QA"}
                  busy={runningAgent === "editor_qa"}
                  disabled={runningAgent !== null || !activeStory.article}
                  onAction={() => void onRunAgent(activeStory.id, "editor_qa", customAngle)}
                />
                {activeStory.editorQa ? (
                  <div className="space-y-5">
                    <p className="text-xs font-semibold text-ink">
                      Recommendation:{" "}
                      <span className="text-cyan-accent">
                        {activeStory.editorQa.recommendation.replace(/_/g, " ")}
                      </span>{" "}
                      · Suggested slot: {activeStory.editorQa.suggestedPublishSlot}
                    </p>
                    <p className="text-sm leading-relaxed text-ink">
                      {activeStory.editorQa.editorialSummary}
                    </p>
                    <div className="grid grid-cols-1 gap-6 border-t border-rule pt-5 md:grid-cols-2">
                      <BulletList title="Strengths" items={activeStory.editorQa.strengths} />
                      <BulletList
                        title="Revision Directives"
                        items={activeStory.editorQa.revisionDirectives}
                      />
                    </div>
                    <div className="border-t border-rule pt-4">
                      <BulletList
                        title="Compliance Notes"
                        items={activeStory.editorQa.complianceNotes}
                      />
                      <p className="mt-3 text-xs italic text-ink-subtle">
                        Disclosure: {activeStory.editorQa.disclosureLine}
                      </p>
                    </div>
                  </div>
                ) : (
                  <EmptyStage text="Run Chief Editor QA to review compliance notes, disclosure language, and final sign-off readiness." />
                )}
              </div>
            )}
          </div>
        </div>

        {/* Right Rail: Human Sign-Off, Snapshots & Audit Log */}
        <aside className="space-y-6 lg:col-span-4">
          <section className="space-y-4 rounded-lg border border-rule bg-surface p-5">
            <div>
              <h2 className="font-serif text-lg font-semibold text-ink">
                Human Approval &amp; Publishing
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-ink-muted">
                Every article requires human sign-off before appearing on the public Edition.
              </p>
            </div>

            <textarea
              rows={3}
              value={editorNote}
              onChange={(e) => setEditorNote(e.target.value)}
              placeholder="Sign-off note, correction statement, or revision instruction..."
              className="w-full rounded-md border border-rule bg-paper/50 px-3 py-2 text-sm text-ink placeholder:text-ink-subtle focus-visible:outline-2 focus-visible:outline-lapis"
            />

            {(activeStory.status === "approved" ||
              activeStory.status === "published" ||
              activeStory.status === "updated") && (
              <div className="flex items-center gap-2 rounded-md border border-forest/40 bg-forest/15 px-3 py-2 text-xs font-medium text-forest-text">
                <Check className="h-4 w-4 shrink-0" />
                <span>
                  {activeStory.status === "approved"
                    ? "Approved — ready to publish to the public Edition."
                    : "Approved and published to the public Edition."}
                </span>
              </div>
            )}

            <div className="grid grid-cols-1 gap-2">
              {(() => {
                const isBusy = transitioningStoryId === activeStory.id;
                const isApproved = activeStory.status === "approved";
                const isPublished =
                  activeStory.status === "published" || activeStory.status === "updated";
                return (
                  <>
                    <button
                      type="button"
                      disabled={!activeStory.article || isBusy || isPublished}
                      onClick={() => void onTransition(activeStory.id, "published", editorNote)}
                      className="inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-md bg-forest px-3.5 py-2 text-xs font-medium text-white hover:opacity-90 disabled:cursor-default disabled:opacity-75"
                    >
                      {isBusy && transitioningStatus === "published" ? (
                        <>
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          Publishing...
                        </>
                      ) : isPublished ? (
                        <>
                          <Check className="h-3.5 w-3.5" />
                          Published
                        </>
                      ) : isApproved ? (
                        "Publish to Edition"
                      ) : (
                        "Approve & Publish to Edition"
                      )}
                    </button>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        disabled={!activeStory.article || isBusy || isApproved || isPublished}
                        onClick={() => void onTransition(activeStory.id, "approved", editorNote)}
                        className={`inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-md border px-3 py-2 text-xs font-medium disabled:cursor-default ${
                          isApproved || isPublished
                            ? "border-forest/45 bg-forest/15 text-forest-text"
                            : "border-rule-strong bg-surface text-ink hover:bg-paper disabled:opacity-45"
                        }`}
                      >
                        {isBusy && transitioningStatus === "approved" ? (
                          <>
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            Approving...
                          </>
                        ) : isApproved || isPublished ? (
                          <>
                            <Check className="h-3.5 w-3.5" />
                            Approved
                          </>
                        ) : (
                          "Approve only"
                        )}
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() =>
                          void onTransition(activeStory.id, "revision_requested", editorNote)
                        }
                        className="cursor-pointer rounded-md border border-amber-ink/35 bg-amber-soft px-3 py-2 text-xs font-medium text-amber-ink transition-opacity hover:opacity-85 disabled:opacity-45"
                      >
                        Request revision
                      </button>
                    </div>
                  </>
                );
              })()}
              {activeStory.status === "published" || activeStory.status === "updated" ? (
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    disabled={transitioningStoryId === activeStory.id}
                    onClick={() => void onTransition(activeStory.id, "updated", editorNote)}
                    className="cursor-pointer rounded-md border border-cyan-accent/35 bg-lapis-soft px-3 py-2 text-xs font-medium text-cyan-accent transition-opacity hover:opacity-85 disabled:opacity-45"
                  >
                    Post correction
                  </button>
                  <button
                    type="button"
                    disabled={transitioningStoryId === activeStory.id}
                    onClick={() => void onTransition(activeStory.id, "retracted", editorNote)}
                    className="cursor-pointer rounded-md border border-crimson/35 bg-crimson-soft px-3 py-2 text-xs font-medium text-crimson transition-opacity hover:opacity-85 disabled:opacity-45"
                  >
                    Retract
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  disabled={transitioningStoryId === activeStory.id}
                  onClick={() => void onTransition(activeStory.id, "rejected", editorNote)}
                  className="cursor-pointer rounded-md border border-crimson/35 bg-crimson-soft px-3 py-2 text-xs font-medium text-crimson transition-opacity hover:opacity-85 disabled:opacity-45"
                >
                  Reject story
                </button>
              )}
            </div>
          </section>

          <section className="space-y-3 rounded-lg border border-rule bg-surface p-5">
            <h2 className="font-serif text-lg font-semibold text-ink">
              Source Snapshots ({activeStory.sourceSnapshots.length})
            </h2>
            <div className="divide-y divide-rule">
              {activeStory.sourceSnapshots.map((src) => (
                <div key={src.id} className="space-y-1 py-3 first:pt-1 last:pb-0">
                  <a
                    href={src.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-start gap-1 text-sm font-medium leading-snug text-ink hover:text-cyan-accent"
                  >
                    <span>{src.title}</span>
                    <ArrowUpRight className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  </a>
                  <p className="font-mono text-[11px] text-ink-subtle">
                    {src.source} · auth {src.authorityScore} · #{src.snapshotHash.slice(0, 8)}
                  </p>
                </div>
              ))}
            </div>
          </section>

          <section className="space-y-3 rounded-lg border border-rule bg-surface p-5">
            <h2 className="font-serif text-lg font-semibold text-ink">Audit Trail</h2>
            <div className="divide-y divide-rule text-xs">
              {activeStory.events.slice(0, 8).map((ev) => (
                <div key={ev.id} className="space-y-0.5 py-2.5 first:pt-1 last:pb-0">
                  <p className="font-medium text-ink">{ev.summary}</p>
                  {ev.note && <p className="line-clamp-2 text-ink-muted">{ev.note}</p>}
                  <p className="font-mono text-[11px] text-ink-subtle tabular-nums">
                    {ev.actor.replace("_", " ")} · {formatUtcTimestamp(ev.timestamp)}
                  </p>
                </div>
              ))}
            </div>
          </section>

          <button
            type="button"
            onClick={() => void onDeleteStory(activeStory.id)}
            className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-medium text-ink-subtle hover:text-crimson"
          >
            <Trash2 className="h-3.5 w-3.5" />
            Delete dossier
          </button>
        </aside>
      </div>
    </div>
  );
}

function StageHeader({
  title,
  subtitle,
  buttonLabel,
  busy,
  disabled,
  onAction,
}: {
  title: string;
  subtitle: string;
  buttonLabel: string;
  busy: boolean;
  disabled: boolean;
  onAction: () => void;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-4 border-b border-rule pb-4">
      <div>
        <h2 className="font-serif text-2xl font-semibold text-ink">{title}</h2>
        <p className="text-xs text-ink-muted">{subtitle}</p>
      </div>
      <button
        type="button"
        disabled={disabled}
        onClick={onAction}
        className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-rule-strong bg-surface px-3.5 py-2 text-xs font-medium text-ink whitespace-nowrap hover:bg-paper disabled:opacity-50"
      >
        {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
        {buttonLabel}
      </button>
    </div>
  );
}

function BulletList({
  title,
  items,
  accent,
}: {
  title: string;
  items: string[];
  accent?: "amber";
}) {
  return (
    <div>
      <h3 className={`text-xs font-semibold ${accent === "amber" ? "text-amber-ink" : "text-ink"}`}>
        {title}
      </h3>
      <ul className="mt-2.5 space-y-2 text-sm leading-relaxed text-ink-muted">
        {items.map((item, idx) => (
          <li key={idx}>— {item}</li>
        ))}
      </ul>
    </div>
  );
}

function EmptyStage({ text }: { text: string }) {
  return <p className="py-16 text-center text-sm leading-relaxed text-ink-muted">{text}</p>;
}
