import path from "path";
import type { AgentManifest, Category, FeedConfig, Niche } from "../src/lib/types.ts";

export const DATA_DIR = path.resolve(process.cwd(), "data");
export const DB_FILE = path.join(DATA_DIR, "newsroom.json");
export const LEGACY_DB_FILE = path.join(DATA_DIR, "financial_news.json");
export const FETCH_INTERVAL_MINUTES = 30;
export const REQUEST_TIMEOUT_MS = 20000;
export const MAX_ITEMS_PER_FEED = 30;
export const MAX_STORED_ARTICLES = 2000;
export const MAX_FETCH_LOGS = 60;
export const MAX_AGENT_LOGS = 200;
export const MAX_AUTO_REVISIONS = 2;
export const CIRCUIT_BREAKER_THRESHOLD = 3;
export const CIRCUIT_BREAKER_COOLDOWN_MS = 45 * 60 * 1000;

// Gemini budget, quota, cache & retry guardrails (configurable via env vars).
export const GEMINI_DAILY_BUDGET_USD = Math.max(
  0,
  Number(process.env.GEMINI_DAILY_BUDGET_USD ?? "1.00")
);
export const GEMINI_MAX_REQUESTS_PER_DAY = Math.max(
  0,
  Number(process.env.GEMINI_MAX_REQUESTS_PER_DAY ?? "40")
);
export const GEMINI_REQUEST_CACHE_TTL_MS =
  Math.max(1, Number(process.env.GEMINI_REQUEST_CACHE_TTL_HOURS ?? "24")) * 60 * 60 * 1000;
export const GEMINI_MAX_RETRIES = Math.min(
  5,
  Math.max(0, Number(process.env.GEMINI_MAX_RETRIES ?? "2"))
);
export const MAX_AI_CACHE_ENTRIES = 200;

// Estimated USD cost per 1M tokens for monitoring dashboards.
export const MODEL_PRICING_PER_1M: Record<string, { input: number; output: number }> = {
  "gemini-helium": { input: 0.3, output: 2.5 },
  "gemini-3.5-flash-lite": { input: 0.075, output: 0.3 },
  "deterministic": { input: 0, output: 0 },
  "local_ollama": { input: 0, output: 0 },
  "local_transformers": { input: 0, output: 0 },
};

export const NICHES: Niche[] = ["Finance", "Technology", "Business"];

export const CATEGORIES: Category[] = [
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

// Declarative Multi-Agent Registry: add niches/roles here without rewriting core orchestration.
export const AGENT_REGISTRY: AgentManifest[] = [
  {
    id: "research.finance",
    name: "Finance & Markets Researcher",
    role: "research",
    niche: "Finance",
    description: "Monitors central banks (Fed, ECB, RBI), SEBI circulars, sovereign yields, and equities.",
    model: "gemini-helium",
    thinkingLevel: "low",
    promptVersion: "v2.0.0",
    scheduleLabel: "Every 30m (post-ingest)",
    tokenBudgetLabel: "40k tokens / run",
  },
  {
    id: "research.technology",
    name: "Technology & AI Researcher",
    role: "research",
    niche: "Technology",
    description: "Tracks foundation models, semiconductor supply chains, cloud infrastructure, and cybersecurity.",
    model: "gemini-helium",
    thinkingLevel: "low",
    promptVersion: "v2.0.0",
    scheduleLabel: "Every 30m (post-ingest)",
    tokenBudgetLabel: "40k tokens / run",
  },
  {
    id: "research.business",
    name: "Business & Corporate Researcher",
    role: "research",
    niche: "Business",
    description: "Covers quarterly earnings, M&A activity, trade policy, supply chains, and Indian enterprises.",
    model: "gemini-helium",
    thinkingLevel: "low",
    promptVersion: "v2.0.0",
    scheduleLabel: "Every 30m (post-ingest)",
    tokenBudgetLabel: "40k tokens / run",
  },
  {
    id: "editorial.chief_editor",
    name: "Chief Editor & Ranker",
    role: "chief_editor",
    niche: "All",
    description: "Evaluates briefs for newsworthiness, assigns story angles, and audits final drafts for compliance.",
    model: "gemini-helium",
    thinkingLevel: "medium",
    promptVersion: "v2.0.0",
    scheduleLabel: "Event-driven",
    tokenBudgetLabel: "32k tokens / run",
  },
  {
    id: "editorial.journalist",
    name: "Broadsheet Journalist",
    role: "journalist",
    niche: "All",
    description: "Drafts original, source-attributed reporting with global and Indian context.",
    model: "gemini-helium",
    thinkingLevel: "medium",
    promptVersion: "v2.0.0",
    scheduleLabel: "Event-driven",
    tokenBudgetLabel: "48k tokens / run",
  },
  {
    id: "editorial.fact_checker",
    name: "Evidence Fact-Checker",
    role: "fact_checker",
    niche: "All",
    description: "Audits atomic claims strictly against stored source snapshots and triggers revision loops.",
    model: "gemini-helium",
    thinkingLevel: "medium",
    promptVersion: "v2.0.0",
    scheduleLabel: "Mandatory post-draft gate",
    tokenBudgetLabel: "32k tokens / run",
  },
  {
    id: "editorial.seo",
    name: "SEO & Distribution Agent",
    role: "seo",
    niche: "All",
    description: "Deterministic slug, meta description, keyword extraction, and NewsArticle metadata (0 AI tokens).",
    model: "deterministic",
    thinkingLevel: "minimal",
    promptVersion: "v2.1-deterministic",
    scheduleLabel: "Pre-publication (0 cost)",
    tokenBudgetLabel: "0 tokens / run",
  },
];

// 3-Niche Approved Source Registry (Finance, Technology, Business — Global + India).
export const FEEDS: FeedConfig[] = [
  // ── Finance & Markets ────────────────────────────────────────────────
  {
    id: "fed-monetary",
    name: "Federal Reserve — Monetary Policy",
    url: "https://www.federalreserve.gov/feeds/press_monetary.xml",
    niche: "Finance",
    region: "Global",
    authorityScore: 98,
    description: "Official FOMC statements, policy rate decisions, and press releases.",
  },
  {
    id: "ecb-press",
    name: "European Central Bank — Press",
    url: "https://www.ecb.europa.eu/rss/press.html",
    niche: "Finance",
    region: "Global",
    authorityScore: 96,
    description: "Eurosystem monetary policy announcements and speeches.",
  },
  {
    id: "rbi-press",
    name: "RBI — Press Releases",
    url: "https://www.rbi.org.in/pressreleases_rss.xml",
    niche: "Finance",
    region: "India",
    authorityScore: 98,
    description: "Reserve Bank of India regulatory circulars and MPC updates.",
  },
  {
    id: "sebi-rss",
    name: "SEBI — Regulatory Feed",
    url: "https://www.sebi.gov.in/sebirss.xml",
    niche: "Finance",
    region: "India",
    authorityScore: 95,
    description: "Securities and Exchange Board of India orders and market guidelines.",
  },
  {
    id: "gnews-global-finance",
    name: "Google News — Global Finance",
    url: "https://news.google.com/rss/search?q=global+finance+OR+central+bank+OR+bond+markets&hl=en-US&gl=US&ceid=US:en",
    niche: "Finance",
    region: "Global",
    authorityScore: 76,
    description: "Aggregated global capital markets, rates, and sovereign debt reporting.",
  },
  {
    id: "gnews-india-markets",
    name: "Google News — Indian Markets",
    url: "https://news.google.com/rss/search?q=Indian+stock+market+OR+Nifty+OR+Sensex+OR+RBI&hl=en-IN&gl=IN&ceid=IN:en",
    niche: "Finance",
    region: "India",
    authorityScore: 76,
    description: "Aggregated NSE Nifty, BSE Sensex, rupee, and Indian equities coverage.",
  },
  // ── Technology & AI ──────────────────────────────────────────────────
  {
    id: "gnews-ai-tech",
    name: "Google News — AI & Cloud",
    url: "https://news.google.com/rss/search?q=artificial+intelligence+OR+semiconductors+OR+cloud+computing&hl=en-US&gl=US&ceid=US:en",
    niche: "Technology",
    region: "Global",
    authorityScore: 78,
    description: "Global frontier AI releases, chip manufacturing, and cloud infrastructure.",
  },
  {
    id: "gnews-india-tech",
    name: "Google News — India Tech & AI",
    url: "https://news.google.com/rss/search?q=India+AI+OR+semiconductor+mission+OR+Indian+IT+stocks+OR+Infosys+TCS&hl=en-IN&gl=IN&ceid=IN:en",
    niche: "Technology",
    region: "India",
    authorityScore: 76,
    description: "Indian software exporters, AI policy, chip fabs, and digital infrastructure.",
  },
  {
    id: "ars-technica",
    name: "Ars Technica — Technology",
    url: "https://feeds.arstechnica.com/arstechnica/technology-lab",
    niche: "Technology",
    region: "Global",
    authorityScore: 84,
    description: "Deep technical reporting on software, chips, security, and research.",
  },
  // ── Business & Corporate ─────────────────────────────────────────────
  {
    id: "gnews-global-business",
    name: "Google News — Global Corporate & M&A",
    url: "https://news.google.com/rss/search?q=earnings+OR+merger+acquisition+OR+supply+chain+OR+IPO&hl=en-US&gl=US&ceid=US:en",
    niche: "Business",
    region: "Global",
    authorityScore: 76,
    description: "Global corporate earnings, mergers, IPO filings, and trade developments.",
  },
  {
    id: "gnews-india-business",
    name: "Google News — Indian Corporate",
    url: "https://news.google.com/rss/search?q=Reliance+OR+Tata+OR+HDFC+OR+India+IPO+OR+quarterly+earnings&hl=en-IN&gl=IN&ceid=IN:en",
    niche: "Business",
    region: "India",
    authorityScore: 76,
    description: "Major Indian conglomerates, corporate earnings, IPOs, and deal flow.",
  },
];

const CATEGORY_KEYWORDS: Array<{ category: Category; terms: string[] }> = [
  {
    category: "Monetary Policy",
    terms: ["interest rate", "rate cut", "rate hike", "repo rate", "mpc", "fomc", "monetary policy", "federal reserve", "ecb", "rbi", "central bank", "basis points", "liquidity"],
  },
  {
    category: "Semiconductors",
    terms: ["semiconductor", "chip", "gpu", "tsmc", "nvidia", "fab", "foundry", "wafer", "intel", "amd", "broadcom"],
  },
  {
    category: "Cybersecurity",
    terms: ["cyber", "breach", "ransomware", "vulnerability", "zero-day", "malware", "encryption", "hack"],
  },
  {
    category: "AI & Cloud",
    terms: ["artificial intelligence", "ai model", "llm", "data center", "data centre", "cloud", "openai", "gemini", "anthropic", "compute", "machine learning"],
  },
  {
    category: "M&A & Deals",
    terms: ["merger", "acquisition", "acquires", "buyout", "takeover", "deal", "private equity", "joint venture", "ipo", "listing"],
  },
  {
    category: "Banking",
    terms: ["bank", "nbfc", "lender", "credit", "deposit", "capital ratio", "basel", "npa", "hdfc", "icici", "sbi", "jpmorgan", "goldman", "banking"],
  },
  {
    category: "Commodities",
    terms: ["oil", "crude", "brent", "gold", "silver", "copper", "opec", "commodity", "natural gas", "lng", "bullion"],
  },
  {
    category: "Policy & Regulation",
    terms: ["sebi", "sec ", "regulation", "regulatory", "circular", "antitrust", "compliance", "tariff", "sanction", "legislation"],
  },
  {
    category: "Macroeconomics",
    terms: ["inflation", "cpi", "wpi", "gdp", "recession", "payroll", "jobs", "unemployment", "fiscal", "deficit", "pmi", "rupee", "dollar", "currency", "economy"],
  },
  {
    category: "Corporate",
    terms: ["earnings", "quarterly", "revenue", "profit", "guidance", "dividend", "buyback", "ceo", "reliance", "tata", "infosys", "tcs", "apple", "microsoft"],
  },
  {
    category: "Markets",
    terms: ["nifty", "sensex", "stock", "equities", "bond", "yield", "treasury", "wall street", "s&p", "nasdaq", "dow", "rally", "selloff", "fii", "dii", "bse", "nse", "etf"],
  },
];

export function classifyCategory(title: string, summary: string, feedId?: string): Category {
  if (feedId === "fed-monetary" || feedId === "ecb-press") return "Monetary Policy";
  if (feedId === "sebi-rss") return "Policy & Regulation";
  const haystack = `${title} ${summary}`.toLowerCase();
  for (const rule of CATEGORY_KEYWORDS) {
    if (rule.terms.some((term) => haystack.includes(term))) {
      return rule.category;
    }
  }
  return "Other";
}

export function getResearchAgentIdForNiche(niche: Niche): string {
  switch (niche) {
    case "Technology":
      return "research.technology";
    case "Business":
      return "research.business";
    default:
      return "research.finance";
  }
}

export function getAgentManifest(agentId: string): AgentManifest {
  return AGENT_REGISTRY.find((a) => a.id === agentId) ?? AGENT_REGISTRY[0];
}
