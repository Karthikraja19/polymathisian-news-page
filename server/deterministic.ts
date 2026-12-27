import type {
  FactCheckClaim,
  FactCheckOutput,
  JournalistArticleOutput,
  SeoOutput,
  StoryRecord,
  StorySourceSnapshot,
} from "../src/lib/types.ts";
import { MODEL_PRICING_PER_1M } from "./config.ts";

const STOPWORDS = new Set([
  "the", "and", "for", "that", "with", "this", "from", "are", "was", "were", "will",
  "has", "have", "had", "not", "but", "about", "into", "over", "after", "before",
  "says", "said", "new", "more", "amid", "how", "why", "what", "when", "where",
  "its", "their", "your", "our", "out", "off", "per", "via", "than", "may", "can",
  "could", "would", "should", "also", "been", "being", "year", "years", "week",
  "month", "today", "according", "reported", "reports", "report", "which", "while",
]);

/**
 * Rough deterministic token estimator (~4 chars per token) when SDK omits usage.
 */
export function estimateTokens(text: string): number {
  if (!text) return 0;
  return Math.max(1, Math.ceil(text.length / 4));
}

export function estimateCostUsd(model: string, inputTokens: number, outputTokens: number): number {
  const rate = MODEL_PRICING_PER_1M[model] ?? { input: 0, output: 0 };
  const cost = (inputTokens / 1_000_000) * rate.input + (outputTokens / 1_000_000) * rate.output;
  return Number(cost.toFixed(6));
}

export function slugifyHeadline(headline: string): string {
  const slug = headline
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, " ")
    .trim()
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .slice(0, 72)
    .replace(/-+$/, "");
  return slug || "polymathisian-report";
}

function truncateAtWord(text: string, maxLen: number): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= maxLen) return clean;
  const cut = clean.slice(0, maxLen - 1);
  const lastSpace = cut.lastIndexOf(" ");
  return (lastSpace > maxLen * 0.6 ? cut.slice(0, lastSpace) : cut).trim() + "…";
}

function extractTopKeywords(text: string, limit: number): string[] {
  const freq = new Map<string, number>();
  const words = text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 4 && !STOPWORDS.has(w) && !/^\d+$/.test(w));

  for (const w of words) {
    freq.set(w, (freq.get(w) ?? 0) + 1);
  }

  return Array.from(freq.entries())
    .sort((a, b) => b[1] - a[1] || b[0].length - a[0].length)
    .slice(0, limit)
    .map(([word]) => word);
}

/**
 * Zero-token deterministic SEO & distribution metadata generator.
 */
export function buildDeterministicSeo(story: StoryRecord): SeoOutput {
  if (!story.article) {
    throw new Error("Draft an article before generating SEO metadata.");
  }

  const { headline, deck, keyTakeaways } = story.article;
  const seoTitle = truncateAtWord(headline, 65);
  const metaDescription = truncateAtWord(deck || keyTakeaways.join(" "), 155);
  const slug = slugifyHeadline(headline);

  const seedKeywords = [
    story.niche,
    story.category,
    story.region,
    ...(story.research?.entities ?? []),
  ].filter(Boolean);

  const extracted = extractTopKeywords(
    `${headline} ${deck} ${keyTakeaways.join(" ")}`,
    10
  );

  const seen = new Set<string>();
  const keywords: string[] = [];
  for (const item of [...seedKeywords, ...extracted]) {
    const key = item.trim().toLowerCase();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    keywords.push(item.trim());
    if (keywords.length >= 8) break;
  }

  const socialExcerpt = truncateAtWord(
    `${deck}${keyTakeaways[0] ? ` ${keyTakeaways[0]}` : ""}`,
    220
  );

  return {
    seoTitle,
    metaDescription,
    slug,
    keywords,
    socialExcerpt,
    newsSection: `${story.niche} · ${story.region}`,
  };
}

function normalizeWords(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter(Boolean);
}

function stripQuotedText(text: string): string {
  return text.replace(/["“][^"”]{1,300}["”]/g, " ");
}

/**
 * Deterministic n-gram anti-plagiarism detector.
 * Flags contiguous `minWords`+ word matches against source titles/summaries
 * outside attributed quotation marks.
 */
export function detectVerbatimOverlap(
  article: JournalistArticleOutput,
  snapshots: StorySourceSnapshot[],
  minWords = 6
): string[] {
  const warnings: string[] = [];
  const sourceNgrams = new Map<string, { source: string; title: string }>();

  for (const snap of snapshots) {
    const corpus = `${snap.title} ${snap.summary || ""}`;
    const words = normalizeWords(corpus);
    for (let i = 0; i <= words.length - minWords; i += 1) {
      const gram = words.slice(i, i + minWords).join(" ");
      if (!sourceNgrams.has(gram)) {
        sourceNgrams.set(gram, { source: snap.source, title: snap.title });
      }
    }
  }

  if (sourceNgrams.size === 0) return warnings;

  const seenGrams = new Set<string>();
  const sections: Array<{ label: string; text: string }> = [
    { label: "Headline", text: article.headline },
    { label: "Deck", text: article.deck },
    ...article.bodyParagraphs.map((p, idx) => ({ label: `Paragraph ${idx + 1}`, text: p })),
  ];

  for (const section of sections) {
    const unquoted = stripQuotedText(section.text);
    const words = normalizeWords(unquoted);
    for (let i = 0; i <= words.length - minWords; i += 1) {
      const gram = words.slice(i, i + minWords).join(" ");
      if (sourceNgrams.has(gram) && !seenGrams.has(gram)) {
        seenGrams.add(gram);
        const hit = sourceNgrams.get(gram)!;
        warnings.push(
          `${section.label} overlaps verbatim with ${hit.source} ("${gram}") — rewrite in original phrasing.`
        );
        if (warnings.length >= 6) return warnings;
      }
    }
  }

  return warnings;
}

/**
 * Deterministic fallback fact-check when Gemini budget/quota is exhausted.
 * Grounds key entity/numeric sentences against stored snapshots and enforces overlap flags.
 */
export function buildDeterministicFactCheck(
  story: StoryRecord,
  overlapWarnings: string[],
  reason: string
): FactCheckOutput {
  const claims: FactCheckClaim[] = [];
  const paragraphs = story.article?.bodyParagraphs ?? [];

  for (const p of paragraphs.slice(0, 6)) {
    const sentence = p.split(/(?<=[.!?])\s+/)[0]?.trim() || p.slice(0, 180);
    const sWords = new Set(normalizeWords(sentence).filter((w) => w.length >= 4 && !STOPWORDS.has(w)));

    let bestSnap: StorySourceSnapshot | null = null;
    let bestHits = 0;

    for (const snap of story.sourceSnapshots) {
      const refWords = new Set(normalizeWords(`${snap.title} ${snap.summary}`));
      let hits = 0;
      for (const w of sWords) {
        if (refWords.has(w)) hits += 1;
      }
      if (hits > bestHits) {
        bestHits = hits;
        bestSnap = snap;
      }
    }

    const verdict: FactCheckClaim["verdict"] =
      bestHits >= 4 ? "supported" : bestHits >= 2 ? "partially_supported" : "unverified";

    claims.push({
      claim: truncateAtWord(sentence, 180),
      verdict,
      sourceId: bestSnap?.id ?? story.sourceSnapshots[0]?.id ?? "unknown",
      sourceRef: bestSnap?.source ?? story.sourceSnapshots[0]?.source ?? "Source snapshot",
      evidenceExcerpt: truncateAtWord(bestSnap?.title ?? "", 140),
      evidenceNote: `Deterministic lexical fallback (${bestHits} shared key terms) — ${reason}.`,
    });
  }

  const supportedCount = claims.filter((c) => c.verdict === "supported").length;
  const unverifiedCount = claims.filter((c) => c.verdict === "unverified").length;
  const overallAssessment: FactCheckOutput["overallAssessment"] =
    overlapWarnings.length > 0 || unverifiedCount > 0 ? "flag" : "caution";

  return {
    overallAssessment,
    summary: `Deterministic fallback audit ran (${reason}): ${supportedCount} lexically supported, ${unverifiedCount} unverified, ${overlapWarnings.length} verbatim overlap warning(s). Manual editorial review recommended.`,
    supportedCount,
    unverifiedCount,
    claims,
    correctionsRecommended: [...overlapWarnings],
    overlapWarnings,
  };
}
