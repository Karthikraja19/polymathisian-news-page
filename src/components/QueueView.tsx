import { useState } from "react";
import { Trash2 } from "lucide-react";
import type { StoryRecord } from "../lib/types";
import {
  formatStoryStatusLabel,
  formatUtcTimestamp,
  statusColorClass,
} from "../lib/format";

interface QueueViewProps {
  stories: StoryRecord[];
  onOpenStory: (storyId: string) => void;
  onDeleteStory: (storyId: string) => Promise<void>;
}

type QueueFilter = "all" | "active" | "review" | "published" | "closed";

const FILTERS: Array<{ id: QueueFilter; label: string }> = [
  { id: "all", label: "All Stories" },
  { id: "active", label: "In Progress" },
  { id: "review", label: "Needs Human Review" },
  { id: "published", label: "Published" },
  { id: "closed", label: "Rejected / Retracted" },
];

export function QueueView({ stories, onOpenStory, onDeleteStory }: QueueViewProps) {
  const [filter, setFilter] = useState<QueueFilter>("all");

  const filtered = stories.filter((s) => {
    if (filter === "active") {
      return ["discovered", "clustered", "researching", "brief_submitted", "selected", "drafting", "fact_checking", "editor_qa"].includes(s.status);
    }
    if (filter === "review") {
      return ["human_review", "revision_requested", "approved", "scheduled"].includes(s.status);
    }
    if (filter === "published") {
      return s.status === "published" || s.status === "updated";
    }
    if (filter === "closed") {
      return s.status === "rejected" || s.status === "retracted" || s.status === "dropped";
    }
    return true;
  });

  return (
    <div className="space-y-8">
      <div className="border-b border-rule pb-8">
        <p className="text-xs font-medium text-ink-muted">Workflow Queue · FSM Governance</p>
        <h1 className="mt-2 font-serif text-3xl font-semibold text-ink">
          Editorial Queue &amp; Archive
        </h1>
        <p className="mt-2 max-w-[62ch] text-[15px] leading-relaxed text-ink-muted">
          Track every story across discovery, research, ranking, drafting, fact-checking, human
          review, and live publication.
        </p>
      </div>

      <div
        className="inline-flex flex-wrap items-center gap-1 rounded-md border border-rule bg-surface p-1"
        role="group"
        aria-label="Filter stories by workflow state"
      >
        {FILTERS.map((f) => (
          <button
            key={f.id}
            type="button"
            onClick={() => setFilter(f.id)}
            className={`cursor-pointer rounded px-3.5 py-1.5 text-xs font-medium whitespace-nowrap ${
              filter === f.id
                ? "bg-lapis text-white"
                : "text-ink-muted hover:bg-paper hover:text-ink"
            }`}
          >
            {f.label}
          </button>
        ))}
      </div>

      {filtered.length === 0 ? (
        <div className="rounded-lg border border-rule bg-surface px-6 py-16 text-center">
          <h2 className="font-serif text-xl font-medium text-ink">No stories in this stage</h2>
          <p className="mt-2 text-sm text-ink-muted">
            Assign a story cluster from the Wire tab or run Auto-Brief to populate the queue.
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

            return (
              <div
                key={s.id}
                className="grid grid-cols-1 gap-4 px-5 py-5 transition-colors hover:bg-paper/50 lg:grid-cols-12 lg:items-center"
              >
                <div className="space-y-1 lg:col-span-6">
                  <button
                    type="button"
                    onClick={() => onOpenStory(s.id)}
                    className="cursor-pointer text-left font-serif text-lg font-semibold leading-snug text-ink hover:text-cyan-accent"
                  >
                    {s.article?.headline || s.topicTitle}
                  </button>
                  <p className="text-xs text-ink-muted">
                    {s.niche} · {s.region} · {s.sourceSnapshots.length} source(s) ·{" "}
                    <span className="font-mono tabular-nums">{doneCount}/6</span> stages complete
                  </p>
                </div>

                <div className="space-y-0.5 text-xs lg:col-span-3">
                  <p className={`font-semibold ${statusColorClass(s.status)}`}>
                    {formatStoryStatusLabel(s.status)}
                  </p>
                  <p className="font-mono text-ink-subtle tabular-nums">
                    Updated {formatUtcTimestamp(s.updatedAt)}
                  </p>
                </div>

                <div className="flex items-center gap-4 lg:col-span-3 lg:justify-end">
                  <button
                    type="button"
                    onClick={() => onOpenStory(s.id)}
                    className="cursor-pointer rounded-md border border-rule-strong bg-surface px-3.5 py-1.5 text-xs font-medium text-ink whitespace-nowrap hover:bg-paper"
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
