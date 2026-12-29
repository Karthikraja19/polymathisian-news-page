export type Niche = "Finance" | "Technology" | "Business";

export type Region = "Global" | "India";

export type Category =
  | "Monetary Policy"
  | "Markets"
  | "Banking"
  | "Macroeconomics"
  | "AI & Cloud"
  | "Semiconductors"
  | "Cybersecurity"
  | "Corporate"
  | "M&A & Deals"
  | "Commodities"
  | "Policy & Regulation"
  | "Other";

export type StoryStatus =
  | "discovered"
  | "clustered"
  | "researching"
  | "brief_submitted"
  | "selected"
  | "dropped"
  | "drafting"
  | "fact_checking"
  | "revision_requested"
  | "editor_qa"
  | "human_review"
  | "approved"
  | "scheduled"
  | "published"
  | "updated"
  | "retracted"
  | "rejected";

export type AgentRole =
  | "research"
  | "chief_editor"
  | "journalist"
  | "fact_checker"
  | "seo";

export interface AgentManifest {
  id: string;
  name: string;
  role: AgentRole;
  niche: Niche | "All";
  description: string;
  model: string;
  thinkingLevel: "minimal" | "low" | "medium" | "high";
  promptVersion: string;
  scheduleLabel: string;
  tokenBudgetLabel: string;
}

export type ExecutionProvider =
  | "deterministic"
  | "local_ollama"
  | "local_transformers"
  | "local_fastapi"
  | "gemini";

export interface ModelHealthEntry {
  name: string;
  role: string;
  device: string;
  status: "loaded" | "not_loaded" | "offline" | "fallback";
  detail?: string;
}

export interface JobQueueSummary {
  pending: number;
  processing: number;
  completed: number;
  failed: number;
  retryScheduled: number;
}

export interface LocalServiceStatus {
  storageEngine: "sqlite" | "json";
  sqlitePath: string;
  sqliteHealthy: boolean;
  nlpServiceUrl: string;
  nlpServiceHealthy: boolean;
  ollamaBaseUrl: string;
  ollamaHealthy: boolean;
  ollamaModel: string;
  ollamaLoaded: boolean;
  externalApiRequired: false;
  jobs: JobQueueSummary;
  models: ModelHealthEntry[];
  checkedAt: string;
}

export interface AgentExecutionLog {
  id: string;
  agentId: string;
  agentName: string;
  storyId: string;
  model: string;
  provider?: ExecutionProvider;
  promptVersion: string;
  durationMs: number;
  inputTokens?: number;
  outputTokens?: number;
  estimatedCostUsd?: number;
  cacheHit?: boolean;
  fallbackUsed?: boolean;
  status: "ok" | "error";
  note: string;
  errorMessage: string | null;
  executedAt: string;
}

export interface ModelLatencySummary {
  model: string;
  provider: ExecutionProvider;
  runs: number;
  avgDurationMs: number;
  errorCount: number;
}

export interface AiMonitoringSummary {
  dailyBudgetUsd: number;
  dailyRequestCap: number;
  geminiRequestsToday: number;
  geminiCostTodayUsd: number;
  localRequestsToday: number;
  deterministicRequestsToday: number;
  cacheHitsToday: number;
  fallbackCountToday: number;
  totalInputTokens: number;
  totalOutputTokens: number;
  estimatedTotalCostUsd: number;
  successCount: number;
  errorCount: number;
  localVsCloudPercent: number;
  budgetExhausted: boolean;
  avgLatencyByModel: ModelLatencySummary[];
}

export interface Article {
  id: string;
  title: string;
  url: string;
  canonicalUrl: string;
  source: string;
  feedId: string;
  niche: Niche;
  region: Region;
  category: Category;
  authorityScore: number;
  publishedAt: string | null;
  fetchedAt: string;
  summary: string;
  snapshotHash: string;
  entities: string[];
  clusterId: string;
}

export interface StoryCluster {
  id: string;
  leadTitle: string;
  leadArticleId: string;
  niche: Niche;
  region: Region;
  category: Category;
  articleIds: string[];
  sourceCount: number;
  uniquePublishers: string[];
  entities: string[];
  latestAt: string;
  newsworthinessScore: number;
  briefedStoryId: string | null;
}

export interface FeedConfig {
  id: string;
  name: string;
  url: string;
  niche: Niche;
  region: Region;
  authorityScore: number;
  description: string;
}

export interface FeedStatus {
  id: string;
  name: string;
  url: string;
  niche: Niche;
  region: Region;
  authorityScore: number;
  description: string;
  lastCheckedAt: string | null;
  lastStatus: "ok" | "error" | "cooldown" | "pending";
  lastItemCount: number;
  lastNewCount: number;
  lastError: string | null;
  consecutiveErrors: number;
  cooldownUntil: string | null;
  totalCollected: number;
}

export interface FetchLog {
  id: string;
  startedAt: string;
  completedAt: string;
  trigger: "startup" | "scheduled" | "manual";
  newCount: number;
  duplicateCount: number;
  errorCount: number;
  skippedCount: number;
  durationMs: number;
}

export interface NewsroomStats {
  totalArticles: number;
  totalClusters: number;
  last24Hours: number;
  financeCount: number;
  techCount: number;
  businessCount: number;
  feedsConfigured: number;
  healthyFeeds: number;
  storiesCount: number;
  publishedCount: number;
  humanReviewCount: number;
  lastFetchAt: string | null;
  nextScheduledFetchAt: string | null;
  intervalMinutes: number;
  isFetching: boolean;
}

export interface ResearchBriefOutput {
  briefSummary: string;
  storyAngle: string;
  keyFacts: string[];
  entities: string[];
  timeline: string[];
  informationGaps: string[];
  confidenceLevel: "high" | "medium" | "low";
  relatedHeadlines: Array<{ title: string; source: string; url: string }>;
}

export interface EditorRankingOutput {
  selected: boolean;
  priorityTier: "lead" | "feature" | "brief" | "drop";
  rankingRationale: string;
  targetAudience: string;
  editorialInstructions: string[];
  coverageBalanceNote: string;
}

export interface JournalistArticleOutput {
  headline: string;
  deck: string;
  kicker: string;
  byline: string;
  bodyParagraphs: string[];
  keyTakeaways: string[];
  pullQuote: string;
  globalImplications: string[];
  indiaImplications: string[];
  sourceAttributions: Array<{ sourceId: string; source: string; title: string; url: string }>;
}

export interface FactCheckClaim {
  claim: string;
  verdict: "supported" | "partially_supported" | "unverified";
  sourceId: string;
  sourceRef: string;
  evidenceExcerpt: string;
  evidenceNote: string;
}

export interface FactCheckOutput {
  overallAssessment: "pass" | "caution" | "flag";
  summary: string;
  supportedCount: number;
  unverifiedCount: number;
  claims: FactCheckClaim[];
  correctionsRecommended: string[];
  overlapWarnings?: string[];
}

export interface SeoOutput {
  seoTitle: string;
  metaDescription: string;
  slug: string;
  keywords: string[];
  socialExcerpt: string;
  newsSection: string;
}

export interface ChiefEditorQaOutput {
  recommendation: "approve_for_review" | "request_revision" | "hold";
  editorialSummary: string;
  strengths: string[];
  revisionDirectives: string[];
  complianceNotes: string[];
  disclosureLine: string;
  suggestedPublishSlot: string;
}

export interface PublishingEvent {
  id: string;
  type:
    | "created"
    | "status_change"
    | "approved"
    | "revision_requested"
    | "rejected"
    | "scheduled"
    | "published"
    | "correction"
    | "retracted";
  actor: "system" | "agent" | "human_editor";
  summary: string;
  note: string;
  timestamp: string;
}

export interface StorySourceSnapshot {
  id: string;
  title: string;
  source: string;
  url: string;
  niche: Niche;
  region: Region;
  publishedAt: string | null;
  fetchedAt: string;
  snapshotHash: string;
  authorityScore: number;
  summary: string;
}

export interface StoryRecord {
  id: string;
  clusterId: string | null;
  topicTitle: string;
  niche: Niche;
  region: Region;
  category: Category;
  status: StoryStatus;
  revisionCount: number;
  maxRevisions: number;
  newsworthinessScore: number;
  customAngle: string;
  sourceArticleIds: string[];
  sourceSnapshots: StorySourceSnapshot[];
  research?: ResearchBriefOutput;
  editorRanking?: EditorRankingOutput;
  article?: JournalistArticleOutput;
  factCheck?: FactCheckOutput;
  seo?: SeoOutput;
  editorQa?: ChiefEditorQaOutput;
  humanNotes: string;
  scheduledFor: string | null;
  publishedAt: string | null;
  retractedReason: string | null;
  events: PublishingEvent[];
  createdAt: string;
  updatedAt: string;
}

export interface NewsroomSnapshot {
  articles: Article[];
  clusters: StoryCluster[];
  feeds: FeedStatus[];
  logs: FetchLog[];
  stats: NewsroomStats;
  agents: AgentManifest[];
  agentLogs: AgentExecutionLog[];
  aiMonitoring?: AiMonitoringSummary;
}

export type UserRole = "VIEWER" | "ADMIN";
export type AccountStatus = "pending_verification" | "active" | "suspended";

export interface AuthUser {
  id: string;
  fullName: string;
  email: string | null;
  mobile: string | null;
  role: UserRole;
  emailVerified: boolean;
  mobileVerified: boolean;
  accountStatus: AccountStatus;
  mfaEnabled: boolean;
  mustChangePassword: boolean;
  lastLoginAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface OtpChannels {
  emailConfigured: boolean;
  emailProvider: "resend" | "smtp" | "none";
  whatsappConfigured: boolean;
  whatsappProvider: "meta_cloud" | "none";
}

export interface AuthStatus {
  authenticated: boolean;
  user: AuthUser | null;
  adminExists: boolean;
  bootstrapTokenRequired: boolean;
  otpChannels: OtpChannels;
}

export interface AdminUserStats {
  totalUsers: number;
  viewers: number;
  admins: number;
  activeUsers: number;
  pendingUsers: number;
  suspendedUsers: number;
}

export interface AuthAuditLog {
  id: string;
  userId: string | null;
  eventType: string;
  actorRole: string | null;
  identifierHint: string | null;
  ipAddress: string | null;
  outcome: "ok" | "denied" | "error";
  detail: string;
  createdAt: string;
}

export interface AdminOverview {
  newsroom: NewsroomStats;
  users: AdminUserStats;
  recentAudit: AuthAuditLog[];
}

