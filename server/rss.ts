import crypto from "crypto";
import { XMLParser } from "fast-xml-parser";
import type { Article, FeedConfig, FetchLog } from "../src/lib/types.ts";
import {
  classifyCategory,
  FEEDS,
  MAX_ITEMS_PER_FEED,
  REQUEST_TIMEOUT_MS,
} from "./config.ts";
import { canonicalizeUrl, computeSnapshotHash, extractEntities } from "./clustering.ts";
import { store } from "./store.ts";

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: "@_",
  textNodeName: "#text",
  trimValues: true,
  parseTagValue: false,
});

function extractText(val: unknown): string {
  if (val == null) return "";
  if (typeof val === "string") return val;
  if (typeof val === "number" || typeof val === "boolean") return String(val);
  if (typeof val === "object") {
    const obj = val as Record<string, unknown>;
    if (typeof obj["#text"] === "string") return obj["#text"];
    if (typeof obj["__cdata"] === "string") return obj["__cdata"];
    if (typeof obj["@_href"] === "string") return obj["@_href"];
  }
  return "";
}

function decodeEntities(text: string): string {
  return text
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&nbsp;/g, " ")
    .replace(/&#(\d+);/g, (_, code) => {
      const n = Number(code);
      return Number.isFinite(n) ? String.fromCharCode(n) : "";
    })
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => {
      const n = parseInt(hex, 16);
      return Number.isFinite(n) ? String.fromCharCode(n) : "";
    });
}

function cleanHtml(raw: string): string {
  if (!raw) return "";
  const withoutTags = raw
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ");
  return decodeEntities(withoutTags).replace(/\s+/g, " ").trim().slice(0, 700);
}

function normalizeDate(raw: string): string | null {
  if (!raw) return null;
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toISOString();
}

function extractLink(entry: Record<string, unknown>): string {
  const link = entry.link;
  if (typeof link === "string") return link.trim();
  if (Array.isArray(link)) {
    const preferred =
      link.find(
        (l) =>
          typeof l === "object" &&
          l !== null &&
          (l as Record<string, unknown>)["@_rel"] === "alternate"
      ) || link[0];
    return extractText(preferred).trim();
  }
  if (typeof link === "object" && link !== null) {
    return extractText(link).trim();
  }
  return extractText(entry.guid).trim();
}

function isSafeHttpUrl(url: string): boolean {
  try {
    const u = new URL(url);
    return u.protocol === "https:" || u.protocol === "http:";
  } catch {
    return false;
  }
}

function parseFeedItems(xmlText: string, feed: FeedConfig, fetchedAt: string): Article[] {
  const doc = parser.parse(xmlText) as Record<string, unknown>;
  const articles: Article[] = [];

  let rawItems: unknown[] = [];
  const rss = doc.rss as Record<string, unknown> | undefined;
  const channel = rss?.channel as Record<string, unknown> | undefined;
  const rdf = doc["rdf:RDF"] as Record<string, unknown> | undefined;
  const atomFeed = doc.feed as Record<string, unknown> | undefined;

  if (channel?.item) {
    rawItems = Array.isArray(channel.item) ? channel.item : [channel.item];
  } else if (rdf?.item) {
    rawItems = Array.isArray(rdf.item) ? rdf.item : [rdf.item];
  } else if (atomFeed?.entry) {
    rawItems = Array.isArray(atomFeed.entry) ? atomFeed.entry : [atomFeed.entry];
  }

  for (const raw of rawItems.slice(0, MAX_ITEMS_PER_FEED)) {
    if (!raw || typeof raw !== "object") continue;
    const item = raw as Record<string, unknown>;
    const rawTitle = cleanHtml(extractText(item.title));
    const url = extractLink(item);
    if (!rawTitle || !url || !isSafeHttpUrl(url)) continue;

    let title = rawTitle;
    let source = feed.name;
    const sourceNode = extractText(item.source).trim();
    if (sourceNode) {
      source = cleanHtml(sourceNode) || feed.name;
    }
    if (feed.id.startsWith("gnews-")) {
      const lastDash = rawTitle.lastIndexOf(" - ");
      if (lastDash > 18) {
        const suffix = rawTitle.slice(lastDash + 3).trim();
        if (suffix.length > 0 && suffix.length <= 50) {
          title = rawTitle.slice(0, lastDash).trim();
          if (!sourceNode) source = suffix;
        }
      }
    }

    const summary = cleanHtml(
      extractText(item.description) ||
        extractText(item.summary) ||
        extractText(item["content:encoded"]) ||
        extractText(item.content)
    );

    const publishedAt = normalizeDate(
      extractText(item.pubDate) ||
        extractText(item.published) ||
        extractText(item.updated) ||
        extractText(item["dc:date"])
    );

    const canonicalUrl = canonicalizeUrl(url);
    const id = store.createArticleId(canonicalUrl, title);
    const category = classifyCategory(title, summary, feed.id);
    const snapshotHash = computeSnapshotHash(title, summary, canonicalUrl);
    const entities = extractEntities(title, summary);

    articles.push({
      id,
      title,
      url,
      canonicalUrl,
      source,
      feedId: feed.id,
      niche: feed.niche,
      region: feed.region,
      category,
      authorityScore: feed.authorityScore,
      publishedAt,
      fetchedAt,
      summary,
      snapshotHash,
      entities,
      clusterId: "",
    });
  }

  return articles;
}

async function fetchSingleFeed(
  feed: FeedConfig,
  force: boolean
): Promise<{ newCount: number; duplicateCount: number; error: boolean; skipped: boolean }> {
  const statusMap = store.getFeedStatuses();
  const status = statusMap.find((f) => f.id === feed.id);

  // Circuit breaker: skip feeds currently in cooldown unless forced manually.
  if (!force && status?.cooldownUntil && new Date(status.cooldownUntil).getTime() > Date.now()) {
    return { newCount: 0, duplicateCount: 0, error: false, skipped: true };
  }

  const checkedAt = new Date().toISOString();
  try {
    const response = await fetch(feed.url, {
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      headers: {
        "User-Agent": "Mozilla/5.0 (compatible; POLYMATHISIAN-Newsroom/2.0; +https://localhost)",
        Accept:
          "application/rss+xml, application/atom+xml, application/xml, text/xml;q=0.9, */*;q=0.8",
      },
    });

    if (!response.ok) {
      throw new Error(`HTTP ${response.status} ${response.statusText}`);
    }

    const xmlText = await response.text();
    const items = parseFeedItems(xmlText, feed, checkedAt);
    const { newCount, duplicateCount } = store.addArticles(items);

    store.recordFeedResult(feed.id, {
      ok: true,
      itemCount: items.length,
      newCount,
      error: null,
      checkedAt,
    });

    return { newCount, duplicateCount, error: false, skipped: false };
  } catch (err) {
    const message = err instanceof Error ? err.message : "Feed request failed";
    store.recordFeedResult(feed.id, {
      ok: false,
      itemCount: 0,
      newCount: 0,
      error: message,
      checkedAt,
    });
    return { newCount: 0, duplicateCount: 0, error: true, skipped: false };
  }
}

export async function fetchAllFeeds(
  trigger: "startup" | "scheduled" | "manual",
  force = false
): Promise<FetchLog> {
  if (store.getIsFetching()) {
    const existing = store.getFetchLogs(1)[0];
    if (existing) return existing;
  }

  store.setFetching(true);
  const startedAt = new Date().toISOString();
  const startMs = Date.now();
  let newCount = 0;
  let duplicateCount = 0;
  let errorCount = 0;
  let skippedCount = 0;

  try {
    const results = await Promise.all(FEEDS.map((feed) => fetchSingleFeed(feed, force)));
    for (const r of results) {
      newCount += r.newCount;
      duplicateCount += r.duplicateCount;
      if (r.error) errorCount += 1;
      if (r.skipped) skippedCount += 1;
    }
  } finally {
    store.setFetching(false);
  }

  const completedAt = new Date().toISOString();
  const log: FetchLog = {
    id: crypto.randomUUID().slice(0, 8),
    startedAt,
    completedAt,
    trigger,
    newCount,
    duplicateCount,
    errorCount,
    skippedCount,
    durationMs: Date.now() - startMs,
  };
  store.recordFetchLog(log);
  return log;
}
