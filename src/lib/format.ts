import type { Category, Niche, StoryRecord, StoryStatus } from "./types";

export const NICHE_OPTIONS: Array<Niche | "All"> = ["All", "Finance", "Technology", "Business"];

export const CATEGORY_OPTIONS: Array<Category | "All"> = [
  "All",
  "Monetary Policy",
  "Markets",
  "Banking",
  "Macroeconomics",
  "AI & Cloud",
  "Semiconductors",
  "Cybersecurity",
  "Corporate",
  "M&A & Deals",
  "Commodities",
  "Policy & Regulation",
  "Other",
];

export function formatUtcTimestamp(iso: string | null): string {
  if (!iso) return "Unavailable";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "Unavailable";
  return (
    new Intl.DateTimeFormat("en-GB", {
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
      timeZone: "UTC",
    }).format(d) + " UTC"
  );
}

export function formatRelativeTime(iso: string | null): string {
  if (!iso) return "Not yet";
  const ms = Date.now() - new Date(iso).getTime();
  if (Number.isNaN(ms)) return "Not yet";
  const mins = Math.floor(ms / 60000);
  if (mins < 1) return "Just now";
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return `${days}d ago`;
}

export function formatStoryStatusLabel(status: StoryStatus): string {
  switch (status) {
    case "discovered":
      return "Discovered";
    case "clustered":
      return "Clustered";
    case "researching":
      return "Researching";
    case "brief_submitted":
      return "Brief submitted";
    case "selected":
      return "Selected";
    case "dropped":
      return "Dropped";
    case "drafting":
      return "Drafting";
    case "fact_checking":
      return "Fact-checking";
    case "revision_requested":
      return "Revision requested";
    case "editor_qa":
      return "Editor QA";
    case "human_review":
      return "Human review";
    case "approved":
      return "Approved";
    case "scheduled":
      return "Scheduled";
    case "published":
      return "Published";
    case "updated":
      return "Updated";
    case "retracted":
      return "Retracted";
    case "rejected":
      return "Rejected";
  }
}

export function statusColorClass(status: StoryStatus): string {
  switch (status) {
    case "published":
    case "approved":
    case "updated":
      return "text-forest-text";
    case "revision_requested":
    case "human_review":
    case "scheduled":
      return "text-amber-ink";
    case "rejected":
    case "retracted":
    case "dropped":
      return "text-crimson";
    default:
      return "text-ink-muted";
  }
}

export function buildNewsArticleJsonLd(story: StoryRecord): string {
  const headline = story.seo?.seoTitle || story.article?.headline || story.topicTitle;
  const description = story.seo?.metaDescription || story.article?.deck || "";
  return JSON.stringify(
    {
      "@context": "https://schema.org",
      "@type": "NewsArticle",
      headline,
      description,
      articleSection: story.seo?.newsSection || story.niche,
      keywords: story.seo?.keywords || [story.niche, story.category, story.region],
      datePublished: story.publishedAt || story.createdAt,
      dateModified: story.updatedAt,
      author: {
        "@type": "Organization",
        name: story.article?.byline || "POLYMATHISIAN Newsroom",
      },
      publisher: {
        "@type": "Organization",
        name: "POLYMATHISIAN",
      },
      citation: story.sourceSnapshots.map((s) => s.url),
    },
    null,
    2
  );
}

export function exportStoryAsMarkdown(story: StoryRecord): string {
  const lines: string[] = [];
  if (story.article) {
    lines.push(`*${story.article.kicker}*`);
    lines.push(`# ${story.article.headline}`);
    lines.push("");
    lines.push(`> ${story.article.deck}`);
    lines.push("");
    lines.push(`**${story.article.byline}** · ${story.niche} · ${story.region} · ${story.category}`);
    lines.push("");
    for (const p of story.article.bodyParagraphs) {
      lines.push(p);
      lines.push("");
    }
    if (story.article.pullQuote) {
      lines.push(`> "${story.article.pullQuote}"`);
      lines.push("");
    }
    if (story.article.keyTakeaways.length > 0) {
      lines.push("## Key Takeaways");
      for (const item of story.article.keyTakeaways) {
        lines.push(`- ${item}`);
      }
      lines.push("");
    }
    if (story.article.sourceAttributions.length > 0) {
      lines.push("## Verified Source Attributions");
      for (const s of story.article.sourceAttributions) {
        lines.push(`- [${s.title}](${s.url}) — ${s.source} (\`${s.sourceId}\`)`);
      }
      lines.push("");
    }
  } else {
    lines.push(`# ${story.topicTitle}`);
    lines.push("");
    lines.push("Article draft not yet generated.");
  }

  if (story.editorQa?.disclosureLine) {
    lines.push(`*${story.editorQa.disclosureLine}*`);
    lines.push("");
  }

  lines.push("---");
  lines.push(`Workflow status: ${formatStoryStatusLabel(story.status)}`);
  if (story.seo?.slug) lines.push(`Slug: /${story.seo.slug}`);
  if (story.humanNotes) lines.push(`Editor notes: ${story.humanNotes}`);
  return lines.join("\n");
}
