import { useState } from "react";
import { Check, Loader2, Trash2 } from "lucide-react";
import type { StoryRecord, StoryStatus } from "../lib/types";
import {
  formatStoryStatusLabel,
  formatUtcTimestamp,
  statusColorClass,
} from "../lib/format";

export type QueueFilter = "all" | "active" | "review" | "approved" | "published" | "closed";

interface QueueViewProps {
  stories: StoryRecord[];
  filter: QueueFilter;
  onFilterChange: (filter: QueueFilter) => void;
  onOpenStory: (storyId: string) => void;
  onTransition: (storyId: string, status: StoryStatus, note: string) => Promise<void>;
  onBulkTransition: (storyIds: string[], status: StoryStatus) => Promise<void>;
  onDeleteStory: (storyId: string) => Promise<void>;
  transitioningStoryId: string | null;
  transitioningStatus: StoryStatus | null;
}

const ACTIVE_STATUSES: StoryStatus[] = [
  "discovered",
  "clustered",
  "researching",
  "brief_submitted",
  "selected",
  "drafting",
  "fact_checking",
  "editor_qa",
];
const REVIEW_STATUSES: StoryStatus[] = ["human_review", "revision_requested", "scheduled"];
const PUBLISHED_STATUSES: StoryStatus[] = ["published", "updated"];
const CLOSED_STATUSES: StoryStatus[] = ["rejected", "retracted", "dropped"];

function matchesFilter(status: StoryStatus, filter: QueueFilter): boolean {
  if (filter === "active") return ACTIVE_STATUSES.includes(status);
  if (filter === "review") return REVIEW_STATUSES.includes(status);
  if (filter === "approved") return status === "approved";
  if (filter === "published") return PUBLISHED_STATUSES.includes(status);
  if (filter === "closed") return CLOSED_STATUSES.includes(status);
  return true;
}

const FILTERS: Array<{ id: QueueFilter; label: string }> = [
  { id: "all", label: "All Stories" },
  { id: "review", label: "Needs Approval" },
  { id: "approved", label: "Approved" },
  { id: "active", label: "In Progress" },
  { id: "published", label: "Published" },
  { id: "closed", label: "Rejected / Retracted" },
];

export function QueueView({
  stories,
  filter,
  onFilterChange,
  onOpenStory,
  onTransition,
  onBulkTransition,
  onDeleteStory,
  transitioningStoryId,
  transitioningStatus,
}: QueueViewProps) {
  const [bulkBusy, setBulkBusy] = useState(false);

  const filtered = stories.filter((s) => matchesFilter(s.status, filter));
  const approvableIds = filtered
    .filter(
      (s) =>
        Boolean(s.article) &&
        s.status !== "approved" &&
        s.status !== "published" &&
        s.status !== "updated" &&
        s.status !== "retracted" &&
        s.status !== "rejected"
    )
    .map((s) => s.id);
  const publishableIds = filtered
    .filter((s) => Boolean(s.article) && s.status === "approved")
    .map((s) => s.id);

  const runBulk = async (ids: string[], status: StoryStatus) => {
    if (ids.length === 0) return;
    setBulkBusy(true);
    try {
      await onBulkTransition(ids, status);
    } finally {
      setBulkBusy(false);
    }
  };

  return (
    <div className="space-y-8">
      <div className="border-b border-rule pb-8">
        <p className="text-xs font-medium text-ink-muted">Workflow Queue · Editorial Approval</p>
        <h1 className="mt-2 font-serif text-3xl font-semibold text-ink">
          Editorial Queue &amp; Approval List
        </h1>
        <p className="mt-2 max-w-[66ch] text-[15px] leading-relaxed text-ink-muted">
          Track every story through research, ranking, drafting, verification, human approval, and
          live publication. Approve or publish items individually or use the batch actions below.
        </p>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          className="inline-flex flex-wrap items-center gap-1 rounded-md border border-rule bg-surface p-1"
          role="group"
          aria-label="Filter stories by workflow state"
        >
          {FILTERS.map((f) => {
            const count = stories.filter((s) => matchesFilter(s.status, f.id)).length;
            return (
              <button
                key={f.id}
                type="button"
                onClick={() => onFilterChange(f.id)}
                className={`cursor-pointer rounded px-3.5 py-1.5 text-xs font-medium whitespace-nowrap ${
                  filter === f.id
                    ? "bg-lapis text-white"
                    : "text-ink-muted hover:bg-paper hover:text-ink"
                }`}
              >
                {f.label}{" "}
                <span
                  className={`ml-1 font-mono tabular-nums ${
                    filter === f.id ? "text-white/80" : "text-ink-subtle"
                  }`}
                >
                  {count}
                </span>
              </button>
            );
          })}
        </div>

        {(approvableIds.length > 1 || publishableIds.length > 1) && (
          <div className="flex flex-wrap items-center gap-2">
            {approvableIds.length > 1 && (
              <button
                type="button"
                disabled={bulkBusy || Boolean(transitioningStoryId)}
                onClick={() => void runBulk(approvableIds, "approved")}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-forest/45 bg-forest/15 px-3.5 py-1.5 text-xs font-medium text-forest-text whitespace-nowrap hover:bg-forest/25 disabled:opacity-60"
              >
                {bulkBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
                Approve All ({approvableIds.length})
              </button>
            )}
            {publishableIds.length > 1 && (
              <button
                type="button"
                disabled={bulkBusy || Boolean(transitioningStoryId)}
                onClick={() => void runBulk(publishableIds, "published")}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-md bg-forest px-3.5 py-1.5 text-xs font-medium text-white whitespace-nowrap hover:opacity-90 disabled:opacity-60"
              >
                {bulkBusy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                Publish All Approved ({publishableIds.length})
              </button>
            )}
          </div>
        )}
      </div>

      {filtered.length === 0 ? (
        <div className="rounded-lg border border-rule bg-surface px-6 py-16 text-center">
          <h2 className="font-serif text-xl font-medium text-ink">No stories in this stage</h2>
          <p className="mt-2 text-sm text-ink-muted">
            {filter === "review"
              ? "Stories appear here automatically once their full pipeline finishes. Check In Progress to track running or queued dossiers."
              : "Assign a story cluster from the Wire tab or run a pipeline to populate the queue."}
          </p>
        </div>
      ) : (
        <div className="divide-y divide-rule rounded-lg border border-rule bg-surface">
          {filtered.map((s) => {
            const doneCount = [
              s.research,
              s.editorRanking,
              s.article,
              s.factCheck,
              s.seo,
              s.editorQa,
            ].filter(Boolean).length;
            const isBusy = transitioningStoryId === s.id;
            const isApproved = s.status === "approved";
            const isPublished = s.status === "published" || s.status === "updated";
            const canApprove =
              Boolean(s.article) && !isApproved && !isPublished && s.status !== "retracted";

            return (
              <div
                key={s.id}
                className="grid grid-cols-1 gap-4 px-5 py-5 transition-colors hover:bg-paper/50 lg:grid-cols-12 lg:items-center"
              >
                <div className="min-w-0 space-y-1.5 lg:col-span-6">
                  <button
                    type="button"
                    onClick={() => onOpenStory(s.id)}
                    className="cursor-pointer text-left font-serif text-lg font-semibold leading-snug text-ink hover:text-cyan-accent"
                  >
                    {s.article?.headline || s.topicTitle}
                  </button>
                  <p className="text-xs text-ink-muted">
                    {s.niche} · {s.region} · {s.sourceSnapshots.length}{" "}
                    {s.sourceSnapshots.length === 1 ? "source" : "sources"} ·{" "}
                    <span className="font-mono tabular-nums">{doneCount}/6</span> stages complete
                  </p>
                  {s.sourceSnapshots.length > 1 && (
                    <p className="line-clamp-1 text-[11px] text-ink-subtle">
                      Includes:{" "}
                      {s.sourceSnapshots
                        .slice(0, 3)
                        .map((src) => src.title)
                        .join(" · ")}
                      {s.sourceSnapshots.length > 3
                        ? ` · +${s.sourceSnapshots.length - 3} more`
                        : ""}
                    </p>
                  )}
                </div>

                <div className="space-y-0.5 text-xs lg:col-span-2">
                  <p className={`inline-flex items-center gap-1 font-semibold ${statusColorClass(s.status)}`}>
                    {(isApproved || isPublished) && <Check className="h-3.5 w-3.5" />}
                    {formatStoryStatusLabel(s.status)}
                  </p>
                  <p className="font-mono text-ink-subtle tabular-nums">
                    Updated {formatUtcTimestamp(s.updatedAt)}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2.5 lg:col-span-4 lg:justify-end">
                  {canApprove && (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void onTransition(s.id, "approved", s.humanNotes || "")}
                      className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-forest/45 bg-forest/15 px-3 py-1.5 text-xs font-medium text-forest-text whitespace-nowrap hover:bg-forest/25 disabled:opacity-60"
                    >
                      {isBusy && transitioningStatus === "approved" ? (
                        <>
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          Approving...
                        </>
                      ) : (
                        "Approve"
                      )}
                    </button>
                  )}

                  {isApproved && (
                    <span className="inline-flex items-center gap-1 rounded-md border border-forest/40 bg-forest/15 px-3 py-1.5 text-xs font-semibold text-forest-text whitespace-nowrap">
                      <Check className="h-3.5 w-3.5" />
                      Approved
                    </span>
                  )}

                  {(canApprove || isApproved) && s.article && (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void onTransition(s.id, "published", s.humanNotes || "")}
                      className="inline-flex cursor-pointer items-center gap-1.5 rounded-md bg-forest px-3 py-1.5 text-xs font-medium text-white whitespace-nowrap hover:opacity-90 disabled:opacity-60"
                    >
                      {isBusy && transitioningStatus === "published" ? (
                        <>
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          Publishing...
                        </>
                      ) : (
                        "Publish"
                      )}
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => onOpenStory(s.id)}
                    className="cursor-pointer rounded-md border border-rule-strong bg-surface px-3 py-1.5 text-xs font-medium text-ink whitespace-nowrap hover:bg-paper"
                  >
                    Open in Desk
                  </button>
                  <button
                    type="button"
                    onClick={() => void onDeleteStory(s.id)}
                    aria-label="Delete story"
                    className="cursor-pointer text-ink-subtle hover:text-crimson"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
