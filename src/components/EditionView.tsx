import { useState } from "react";
import { ArrowLeft, ArrowUpRight, Eye, Search } from "lucide-react";
import type { Niche, StoryRecord } from "../lib/types";
import { formatUtcTimestamp, NICHE_OPTIONS } from "../lib/format";

interface EditionViewProps {
  published: StoryRecord[];
  onGoToWire: () => void;
  onGoToQueue: () => void;
  readerMode?: boolean;
  onToggleReaderMode?: () => void;
  isAdmin?: boolean;
}

export function EditionView({
  published,
  onGoToWire,
  onGoToQueue,
  readerMode = false,
  onToggleReaderMode,
  isAdmin = false,
}: EditionViewProps) {
  const [niche, setNiche] = useState<Niche | "All">("All");
  const [search, setSearch] = useState("");
  const [readingId, setReadingId] = useState<string | null>(null);

  const filtered = published.filter((s) => {
    if (niche !== "All" && s.niche !== niche) return false;
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      return (
        (s.article?.headline || s.topicTitle).toLowerCase().includes(q) ||
        (s.article?.deck || "").toLowerCase().includes(q)
      );
    }
    return true;
  });

  const activeArticle = filtered.find((s) => s.id === readingId) ?? null;

  if (activeArticle && activeArticle.article) {
    const corrections = activeArticle.events.filter((e) => e.type === "correction");
    return (
      <div className="space-y-8">
        <button
          type="button"
          onClick={() => setReadingId(null)}
          className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-medium text-ink-muted hover:text-ink"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to Public Edition
        </button>

        <article className="mx-auto max-w-[740px] space-y-6 rounded-lg border border-rule bg-surface px-6 py-10 sm:px-10">
          <header className="space-y-3 border-b border-rule pb-6">
            <p className="text-xs font-medium text-cyan-accent">
              {activeArticle.niche} <span aria-hidden="true">·</span> {activeArticle.region}{" "}
              <span aria-hidden="true">·</span> {activeArticle.category}
            </p>
            <h1 className="font-serif text-[clamp(1.9rem,3vw,2.65rem)] font-semibold leading-[1.12] text-ink">
              {activeArticle.article.headline}
            </h1>
            <p className="text-base leading-relaxed text-ink-muted">
              {activeArticle.article.deck}
            </p>
            <p className="text-xs text-ink-subtle tabular-nums">
              {activeArticle.article.byline} · Published{" "}
              {formatUtcTimestamp(activeArticle.publishedAt || activeArticle.updatedAt)}
            </p>
          </header>

          {corrections.length > 0 && (
            <div className="rounded-md border border-amber-ink/25 bg-amber-soft px-4 py-3 text-xs text-amber-ink">
              <p className="font-semibold">Corrections &amp; Updates</p>
              <ul className="mt-1.5 space-y-1">
                {corrections.map((c) => (
                  <li key={c.id}>
                    {formatUtcTimestamp(c.timestamp)} — {c.note || c.summary}
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="space-y-5 text-[16px] leading-[1.8] text-ink">
            {activeArticle.article.bodyParagraphs.map((para, idx) => (
              <p key={idx} className={idx === 0 ? "editorial-dropcap" : ""}>
                {para}
              </p>
            ))}
          </div>

          {activeArticle.article.pullQuote && (
            <blockquote className="my-8 border-y border-rule py-6 text-center font-serif text-2xl italic leading-snug text-ink">
              “{activeArticle.article.pullQuote}”
            </blockquote>
          )}

          {activeArticle.article.keyTakeaways.length > 0 && (
            <section className="border-t border-rule pt-6">
              <h2 className="font-serif text-lg font-semibold text-ink">Key Takeaways</h2>
              <ul className="mt-3 space-y-2 text-sm leading-relaxed text-ink-muted">
                {activeArticle.article.keyTakeaways.map((t, i) => (
                  <li key={i}>— {t}</li>
                ))}
              </ul>
            </section>
          )}

          <section className="space-y-3 border-t border-rule pt-6">
            <div>
              <h2 className="font-serif text-lg font-semibold text-ink">
                Sources &amp; Further Reading ({activeArticle.sourceSnapshots.length})
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-ink-subtle">
                This report is an original synthesis written independently by POLYMATHISIAN based on
                the primary releases and reporting linked below. All credit for original reporting
                belongs to the respective publishers.
              </p>
            </div>
            <ul className="divide-y divide-rule text-sm">
              {activeArticle.sourceSnapshots.map((s, idx) => (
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

          <footer className="border-t border-rule pt-5 text-xs leading-relaxed text-ink-subtle">
            <p>
              {activeArticle.editorQa?.disclosureLine ||
                "Original editorial synthesis prepared with editorial review and source attribution. Informational reporting only — not financial advice."}
            </p>
          </footer>
        </article>
      </div>
    );
  }

  const lead = filtered[0] ?? null;
  const rest = filtered.slice(1);

  return (
    <div className="space-y-10">
      <section className="flex flex-col justify-between gap-6 border-b border-rule pb-8 lg:flex-row lg:items-end">
        <div className="space-y-2">
          <p className="text-xs font-medium text-ink-muted">
            Public Edition <span aria-hidden="true">·</span> Finance, Technology &amp; Business
          </p>
          <h1 className="font-sans text-[clamp(2.1rem,3.3vw,3rem)] font-semibold leading-[1.08] tracking-[0.14em] text-ink">
            POLYMATHISIAN
          </h1>
          <p className="font-serif text-base italic text-cyan-accent">
            One Intelligence. Every Perspective.
          </p>
          <p className="max-w-[60ch] text-[15px] leading-relaxed text-ink-muted">
            Original, editor-reviewed reporting synthesizing primary announcements and verified news
            coverage across global finance, technology, and business.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div
            className="inline-flex items-center gap-1 rounded-md border border-rule bg-surface p-1"
            role="group"
            aria-label="Filter public edition by niche"
          >
            {NICHE_OPTIONS.map((opt) => (
              <button
                key={opt}
                type="button"
                onClick={() => setNiche(opt)}
                className={`cursor-pointer rounded px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                  niche === opt ? "bg-lapis text-white" : "text-ink-muted hover:bg-paper hover:text-ink"
                }`}
              >
                {opt}
              </button>
            ))}
          </div>

          <div className="relative w-full sm:w-56">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-subtle" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search edition..."
              aria-label="Search published articles"
              className="h-9 w-full rounded-md border border-rule bg-surface pl-9 pr-3 text-sm text-ink placeholder:text-ink-subtle focus-visible:outline-2 focus-visible:outline-lapis"
            />
          </div>

          {isAdmin && onToggleReaderMode && !readerMode && (
            <button
              type="button"
              onClick={onToggleReaderMode}
              className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-md border border-rule-strong bg-surface px-3 text-xs font-medium text-ink whitespace-nowrap hover:border-cyan-accent hover:text-cyan-accent"
            >
              <Eye className="h-3.5 w-3.5" />
              View as Reader
            </button>
          )}
        </div>
      </section>

      {filtered.length === 0 ? (
        <div className="rounded-lg border border-rule bg-surface px-6 py-20 text-center">
          <h2 className="font-serif text-2xl font-medium text-ink">No articles published yet</h2>
          <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-ink-muted">
            Every story goes through editorial review and source verification before appearing here.
            {isAdmin
              ? " Open a story from the Wire or approve a ready draft in the Queue to publish your first edition."
              : " Check back shortly as new verified financial briefings are published."}
          </p>
          {isAdmin && (
            <div className="mt-6 flex items-center justify-center gap-3">
              <button
                type="button"
                onClick={onGoToWire}
                className="cursor-pointer rounded-md bg-lapis px-4 py-2 text-xs font-medium text-white hover:bg-lapis-hover"
              >
                Browse Wire Clusters
              </button>
              <button
                type="button"
                onClick={onGoToQueue}
                className="cursor-pointer rounded-md border border-rule-strong bg-surface px-4 py-2 text-xs font-medium text-ink hover:bg-paper"
              >
                Open Editorial Queue
              </button>
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-10">
          {lead && lead.article && (
            <article className="grid grid-cols-1 gap-8 border-b border-rule pb-10 lg:grid-cols-12">
              <div className="space-y-4 lg:col-span-8">
                <p className="text-xs font-medium text-cyan-accent">
                  Lead Edition <span aria-hidden="true">·</span> {lead.niche}{" "}
                  <span aria-hidden="true">·</span> {lead.region}{" "}
                  <span aria-hidden="true">·</span> {lead.category}
                </p>
                <h2 className="font-serif text-[clamp(1.8rem,2.8vw,2.5rem)] font-semibold leading-tight text-ink">
                  <button
                    type="button"
                    onClick={() => setReadingId(lead.id)}
                    className="cursor-pointer text-left hover:text-cyan-accent"
                  >
                    {lead.article.headline}
                  </button>
                </h2>
                <p className="max-w-[65ch] text-base leading-relaxed text-ink-muted">
                  {lead.article.deck}
                </p>
                <div className="flex flex-wrap items-center gap-4 pt-2 text-xs text-ink-subtle tabular-nums">
                  <span>{formatUtcTimestamp(lead.publishedAt || lead.updatedAt)}</span>
                  <span aria-hidden="true">·</span>
                  <span>
                    {lead.sourceSnapshots.length}{" "}
                    {lead.sourceSnapshots.length === 1 ? "source" : "sources"} referenced
                  </span>
                  <button
                    type="button"
                    onClick={() => setReadingId(lead.id)}
                    className="cursor-pointer font-medium text-cyan-accent hover:text-ink"
                  >
                    Read full report
                  </button>
                </div>
              </div>

              <div className="space-y-3 border-t border-rule pt-5 lg:col-span-4 lg:border-l lg:border-t-0 lg:pl-8 lg:pt-0">
                <h3 className="text-xs font-semibold text-ink">Key Takeaways</h3>
                <ul className="space-y-2.5 text-sm leading-relaxed text-ink-muted">
                  {lead.article.keyTakeaways.slice(0, 3).map((item, idx) => (
                    <li key={idx}>— {item}</li>
                  ))}
                </ul>
              </div>
            </article>
          )}

          {rest.length > 0 && (
            <div className="grid grid-cols-1 gap-8 md:grid-cols-2 lg:grid-cols-3">
              {rest.map((story) => (
                <article
                  key={story.id}
                  className="flex flex-col justify-between gap-4 border-t border-rule pt-5"
                >
                  <div className="space-y-2">
                    <p className="text-xs text-ink-muted">
                      {story.niche} · {story.region} · {story.category}
                    </p>
                    <h3 className="font-serif text-xl font-semibold leading-snug text-ink">
                      <button
                        type="button"
                        onClick={() => setReadingId(story.id)}
                        className="cursor-pointer text-left hover:text-cyan-accent"
                      >
                        {story.article?.headline || story.topicTitle}
                      </button>
                    </h3>
                    {story.article?.deck && (
                      <p className="line-clamp-3 text-sm leading-relaxed text-ink-muted">
                        {story.article.deck}
                      </p>
                    )}
                  </div>
                  <p className="text-xs text-ink-subtle tabular-nums">
                    {formatUtcTimestamp(story.publishedAt || story.updatedAt)} ·{" "}
                    {story.sourceSnapshots.length}{" "}
                    {story.sourceSnapshots.length === 1 ? "source" : "sources"}
                  </p>
                </article>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
