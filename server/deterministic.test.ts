import test from "node:test";
import assert from "node:assert/strict";
import {
  buildDeterministicFactCheck,
  buildDeterministicSeo,
  detectVerbatimOverlap,
  estimateCostUsd,
  estimateTokens,
  slugifyHeadline,
} from "./deterministic.ts";
import type { StoryRecord } from "../src/lib/types.ts";

function makeStory(overrides?: Partial<StoryRecord>): StoryRecord {
  const now = new Date().toISOString();
  return {
    id: "story-test-1",
    clusterId: "clu-test",
    topicTitle: "RBI holds repo rate steady amid inflation monitoring",
    niche: "Finance",
    region: "India",
    category: "Monetary Policy",
    status: "drafting",
    revisionCount: 0,
    maxRevisions: 2,
    newsworthinessScore: 88,
    customAngle: "",
    sourceArticleIds: ["src-1"],
    sourceSnapshots: [
      {
        id: "src-1",
        title: "RBI keeps benchmark repo rate unchanged at 6.5 percent",
        source: "RBI — Press Releases",
        url: "https://www.rbi.org.in/example",
        niche: "Finance",
        region: "India",
        publishedAt: now,
        fetchedAt: now,
        snapshotHash: "abc123",
        authorityScore: 98,
        summary:
          "The Monetary Policy Committee voted unanimously to keep the policy repo rate unchanged while monitoring core inflation trends closely.",
      },
    ],
    article: {
      headline: "Reserve Bank Holds Benchmark Rate Steady as Policymakers Track Inflation",
      deck: "India's central bank maintained its policy stance according to the latest committee statement, citing ongoing price stability goals.",
      kicker: "India Monetary Policy",
      byline: "POLYMATHISIAN Markets Desk",
      bodyParagraphs: [
        "According to the Reserve Bank of India, policymakers opted not to alter the benchmark borrowing rate at the close of this week's review.",
        "Bond desks in Mumbai noted that attention now shifts toward upcoming consumer price prints and liquidity operations.",
      ],
      keyTakeaways: ["Benchmark rate remains unchanged", "Committee stays focused on inflation"],
      pullQuote: "",
      globalImplications: ["Cross-border yield spreads remain broadly stable"],
      indiaImplications: ["Domestic lenders face unchanged funding conditions"],
      sourceAttributions: [],
    },
    humanNotes: "",
    scheduledFor: null,
    publishedAt: null,
    retractedReason: null,
    events: [],
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

test("slugifyHeadline normalizes text and strips punctuation", () => {
  assert.equal(
    slugifyHeadline("RBI Holds Rate @ 6.5% — What Next?"),
    "rbi-holds-rate-6-5-what-next"
  );
});

test("buildDeterministicSeo returns valid SEO metadata without LLM calls", () => {
  const story = makeStory();
  const seo = buildDeterministicSeo(story);
  assert.ok(seo.seoTitle.length <= 65);
  assert.ok(seo.metaDescription.length <= 155);
  assert.ok(seo.slug.length > 0);
  assert.ok(seo.keywords.length >= 3 && seo.keywords.length <= 8);
  assert.equal(seo.newsSection, "Finance · India");
});

test("detectVerbatimOverlap flags 6+ word copying outside quotes", () => {
  const story = makeStory();
  story.article!.bodyParagraphs.push(
    "The monetary policy committee voted unanimously to keep the policy repo rate unchanged during the meeting."
  );
  const warnings = detectVerbatimOverlap(story.article!, story.sourceSnapshots, 6);
  assert.ok(warnings.length >= 1);
  assert.match(warnings[0], /RBI — Press Releases/);
});

test("detectVerbatimOverlap ignores verbatim text inside quotation marks", () => {
  const story = makeStory();
  story.article!.bodyParagraphs = [
    'The central bank stated it "voted unanimously to keep the policy repo rate unchanged" in its release.',
  ];
  const warnings = detectVerbatimOverlap(story.article!, story.sourceSnapshots, 6);
  assert.equal(warnings.length, 0);
});

test("buildDeterministicFactCheck flags overlap and provides grounded claims", () => {
  const story = makeStory();
  const warnings = ["Paragraph 1 overlaps verbatim with RBI — Press Releases"];
  const report = buildDeterministicFactCheck(story, warnings, "daily cap reached");
  assert.equal(report.overallAssessment, "flag");
  assert.ok(report.claims.length >= 1);
  assert.deepEqual(report.overlapWarnings, warnings);
});

test("estimateTokens and estimateCostUsd compute sensible values", () => {
  assert.equal(estimateTokens(""), 0);
  assert.equal(estimateTokens("abcd"), 1);
  assert.equal(estimateCostUsd("deterministic", 5000, 1000), 0);
  assert.ok(estimateCostUsd("gemini-helium", 1_000_000, 1_000_000) > 2);
});
