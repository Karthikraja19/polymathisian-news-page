import crypto from "crypto";
import type { Article, StoryCluster } from "../src/lib/types.js";

const STOPWORDS = new Set([
  "the", "and", "for", "that", "with", "this", "from", "are", "was", "were", "will",
  "has", "have", "had", "not", "but", "about", "into", "over", "after", "before",
  "says", "said", "new", "more", "amid", "how", "why", "what", "when", "where",
  "its", "their", "your", "our", "out", "off", "per", "via", "than", "may", "can",
  "could", "would", "should", "also", "been", "being", "year", "years", "week",
  "month", "today", "news", "report", "reports", "update", "market", "markets",
  "global", "india", "indian", "stock", "stocks", "shares", "share", "percent",
]);

const KNOWN_ENTITIES = [
  "Federal Reserve", "Fed", "FOMC", "ECB", "RBI", "SEBI", "SEC", "IMF", "OPEC",
  "Nifty", "Sensex", "NSE", "BSE", "S&P 500", "Nasdaq", "Treasury", "Rupee", "Dollar",
  "Nvidia", "TSMC", "Intel", "AMD", "Apple", "Microsoft", "Google", "Meta", "Amazon",
  "OpenAI", "Anthropic", "Infosys", "TCS", "Wipro", "HDFC", "ICICI", "SBI", "Reliance",
  "Tata", "JPMorgan", "Goldman Sachs", "Morgan Stanley", "BlackRock",
];

export function canonicalizeUrl(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl.trim());
    parsed.hash = "";
    const dropParams = [
      "utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content",
      "fbclid", "gclid", "oc", "ref", "source",
    ];
    for (const p of dropParams) {
      parsed.searchParams.delete(p);
    }
    return parsed.toString().replace(/\/+$/, "").toLowerCase();
  } catch {
    return rawUrl.trim().toLowerCase();
  }
}

export function computeSnapshotHash(title: string, summary: string, canonicalUrl: string): string {
  return crypto
    .createHash("sha256")
    .update(`${canonicalUrl}|${title.trim()}|${summary.trim()}`)
    .digest("hex")
    .slice(0, 20);
}

export function extractEntities(title: string, summary: string): string[] {
  const combined = `${title} ${summary}`;
  const found: string[] = [];
  for (const entity of KNOWN_ENTITIES) {
    const regex = new RegExp(`\\b${entity.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i");
    if (regex.test(combined)) {
      found.push(entity);
    }
  }
  return Array.from(new Set(found)).slice(0, 8);
}

function tokenize(text: string): Set<string> {
  const tokens = text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !STOPWORDS.has(w));
  return new Set(tokens);
}

function jaccardSimilarity(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let intersection = 0;
  for (const token of a) {
    if (b.has(token)) intersection += 1;
  }
  const union = a.size + b.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

function computeNewsworthiness(members: Article[]): number {
  const maxAuthority = Math.max(...members.map((m) => m.authorityScore || 70));
  const uniqueSources = new Set(members.map((m) => m.source)).size;
  const corroborationBonus = Math.min((uniqueSources - 1) * 8, 24);
  const latestMs = Math.max(...members.map((m) => new Date(m.publishedAt || m.fetchedAt).getTime()));
  const ageHours = Math.max(0, (Date.now() - latestMs) / (1000 * 60 * 60));
  const freshnessBonus = ageHours < 6 ? 12 : ageHours < 24 ? 6 : 0;
  const entityBonus = members[0].entities.length > 0 ? 4 : 0;
  const score = Math.round(maxAuthority * 0.62 + corroborationBonus + freshnessBonus + entityBonus);
  return Math.max(25, Math.min(99, score));
}

/**
 * Stage 2 Semantic-Lexical Story Clustering:
 * Merges multi-outlet coverage of the same real-world event into 1 StoryCluster.
 */
export function buildStoryClusters(
  articles: Article[],
  existingBriefMap: Map<string, string>
): StoryCluster[] {
  const sorted = [...articles].sort((a, b) => {
    const ta = new Date(a.publishedAt || a.fetchedAt).getTime();
    const tb = new Date(b.publishedAt || b.fetchedAt).getTime();
    return tb - ta;
  });

  interface Bucket {
    id: string;
    lead: Article;
    tokens: Set<string>;
    members: Article[];
  }

  const buckets: Bucket[] = [];

  for (const article of sorted) {
    const artTokens = tokenize(`${article.title} ${article.entities.join(" ")}`);
    let matched: Bucket | null = null;
    let bestSim = 0;

    // Limit scan window to most recent 180 buckets for fast deterministic execution.
    const scanStart = Math.max(0, buckets.length - 180);
    for (let i = scanStart; i < buckets.length; i++) {
      const b = buckets[i];
      if (b.lead.niche !== article.niche) continue;
      const sim = jaccardSimilarity(artTokens, b.tokens);
      const sharedEntities = article.entities.filter((e) => b.lead.entities.includes(e)).length;
      const timeGapHours =
        Math.abs(
          new Date(article.publishedAt || article.fetchedAt).getTime() -
            new Date(b.lead.publishedAt || b.lead.fetchedAt).getTime()
        ) /
        (1000 * 60 * 60);

      if (timeGapHours <= 72 && (sim >= 0.42 || (sim >= 0.28 && sharedEntities >= 2))) {
        if (sim > bestSim) {
          bestSim = sim;
          matched = b;
        }
      }
    }

    if (matched) {
      matched.members.push(article);
      article.clusterId = matched.id;
      for (const t of artTokens) matched.tokens.add(t);
    } else {
      const clusterId = `clu-${article.id.slice(0, 10)}`;
      article.clusterId = clusterId;
      buckets.push({
        id: clusterId,
        lead: article,
        tokens: new Set(artTokens),
        members: [article],
      });
    }
  }

  const clusters: StoryCluster[] = buckets.map((bucket) => {
    // Prefer highest-authority article as lead representative inside the cluster.
    const rankedMembers = [...bucket.members].sort((a, b) => {
      if (b.authorityScore !== a.authorityScore) return b.authorityScore - a.authorityScore;
      return new Date(b.publishedAt || b.fetchedAt).getTime() - new Date(a.publishedAt || a.fetchedAt).getTime();
    });
    const rep = rankedMembers[0];
    const uniquePublishers = Array.from(new Set(rankedMembers.map((m) => m.source)));
    const allEntities = Array.from(new Set(rankedMembers.flatMap((m) => m.entities))).slice(0, 8);
    const latestAt = new Date(
      Math.max(...rankedMembers.map((m) => new Date(m.publishedAt || m.fetchedAt).getTime()))
    ).toISOString();

    return {
      id: bucket.id,
      leadTitle: rep.title,
      leadArticleId: rep.id,
      niche: rep.niche,
      region: rep.region,
      category: rep.category,
      articleIds: rankedMembers.map((m) => m.id),
      sourceCount: rankedMembers.length,
      uniquePublishers,
      entities: allEntities,
      latestAt,
      newsworthinessScore: computeNewsworthiness(rankedMembers),
      briefedStoryId: existingBriefMap.get(bucket.id) ?? null,
    };
  });

  return clusters.sort((a, b) => {
    // Prioritize fresh + high-corroboration clusters
    const recencyA = new Date(a.latestAt).getTime();
    const recencyB = new Date(b.latestAt).getTime();
    const dayBucketA = Math.floor(recencyA / (1000 * 60 * 60 * 12));
    const dayBucketB = Math.floor(recencyB / (1000 * 60 * 60 * 12));
    if (dayBucketB !== dayBucketA) return dayBucketB - dayBucketA;
    return b.newsworthinessScore - a.newsworthinessScore;
  });
}
