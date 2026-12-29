import type {
  AdminOverview,
  AdminUserStats,
  AgentExecutionLog,
  AuthAuditLog,
  AuthStatus,
  AuthUser,
  Category,
  FeedStatus,
  FetchLog,
  NewsroomSnapshot,
  NewsroomStats,
  Niche,
  Region,
  StoryRecord,
  StoryStatus,
} from "./types";

export type AgentStage =
  | "research"
  | "editor_rank"
  | "journalist"
  | "factcheck"
  | "seo"
  | "editor_qa"
  | "pipeline";

export class ApiError extends Error {
  status: number;
  code?: string;
  channel?: "email" | "whatsapp";
  constructor(message: string, status: number, code?: string, channel?: "email" | "whatsapp") {
    super(message);
    this.status = status;
    this.code = code;
    this.channel = channel;
  }
}

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers ?? {});
  if (!headers.has("X-Requested-With")) {
    headers.set("X-Requested-With", "polymathisian");
  }
  const res = await fetch(url, {
    ...init,
    credentials: "include",
    headers,
  });
  const data = (await res.json().catch(() => ({}))) as {
    error?: string;
    code?: string;
    channel?: "email" | "whatsapp";
  } & T;
  if (!res.ok) {
    throw new ApiError(
      data.error || `Request failed (${res.status})`,
      res.status,
      data.code,
      data.channel
    );
  }
  return data;
}

export async function fetchNewsroomSnapshot(params: {
  niche: Niche | "All";
  region: Region | "All";
  category: Category | "All";
  search: string;
}): Promise<NewsroomSnapshot> {
  const qs = new URLSearchParams();
  if (params.niche !== "All") qs.set("niche", params.niche);
  if (params.region !== "All") qs.set("region", params.region);
  if (params.category !== "All") qs.set("category", params.category);
  if (params.search.trim()) qs.set("search", params.search.trim());
  return requestJson<NewsroomSnapshot>(`/api/newsroom?${qs.toString()}`);
}

export async function fetchPublicArticles(params?: {
  niche?: Niche | "All";
  search?: string;
}): Promise<StoryRecord[]> {
  const qs = new URLSearchParams();
  if (params?.niche && params.niche !== "All") qs.set("niche", params.niche);
  if (params?.search?.trim()) qs.set("search", params.search.trim());
  const data = await requestJson<{ articles: StoryRecord[] }>(
    `/api/public/articles?${qs.toString()}`
  );
  return data.articles;
}

export async function triggerManualFetch(force = false): Promise<{
  log: FetchLog;
  feeds: FeedStatus[];
  stats: NewsroomStats;
}> {
  return requestJson("/api/feeds/fetch", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ force }),
  });
}

export async function fetchStories(): Promise<StoryRecord[]> {
  const data = await requestJson<{ stories: StoryRecord[] }>("/api/stories");
  return data.stories;
}

export async function createStoryDossier(payload: {
  articleIds?: string[];
  clusterId?: string;
  topicTitle?: string;
  niche?: Niche;
  region?: Region;
  category?: Category;
  customAngle?: string;
}): Promise<StoryRecord> {
  const data = await requestJson<{ story: StoryRecord }>("/api/stories", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  return data.story;
}

export async function discoverNicheBriefs(
  niche: Niche | "All",
  maxStories = 1
): Promise<StoryRecord[]> {
  const data = await requestJson<{ stories: StoryRecord[] }>("/api/newsroom/discover-briefs", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ niche, maxStories }),
  });
  return data.stories;
}

export async function runStoryAgent(
  storyId: string,
  agent: AgentStage,
  customAngle?: string
): Promise<{ story: StoryRecord; agentLogs: AgentExecutionLog[] }> {
  return requestJson(`/api/stories/${encodeURIComponent(storyId)}/agents/${agent}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ customAngle }),
  });
}

export async function transitionStoryStatus(
  storyId: string,
  status: StoryStatus,
  note: string,
  scheduledFor?: string | null
): Promise<StoryRecord> {
  const data = await requestJson<{ story: StoryRecord }>(
    `/api/stories/${encodeURIComponent(storyId)}/transition`,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status, note, scheduledFor }),
    }
  );
  return data.story;
}

export async function removeStory(storyId: string): Promise<void> {
  await requestJson<{ ok: boolean }>(`/api/stories/${encodeURIComponent(storyId)}`, {
    method: "DELETE",
  });
}

export async function fetchLocalServiceStatus(): Promise<import("./types").LocalServiceStatus> {
  return requestJson<import("./types").LocalServiceStatus>("/api/system/local-status");
}

// ── Authentication & Admin User Management API ──────────────────────────────

export async function fetchAuthStatus(): Promise<AuthStatus> {
  return requestJson<AuthStatus>("/api/auth/status");
}

export async function registerReader(payload: {
  fullName: string;
  identifier: string;
  password: string;
  confirmPassword: string;
}): Promise<{
  ok: boolean;
  channel: "email" | "whatsapp";
  destinationHint: string;
  expiresAt?: string;
  message: string;
}> {
  return requestJson("/api/auth/register", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}

export async function verifyOtpCode(payload: {
  identifier: string;
  otp: string;
}): Promise<{ ok: boolean; user: AuthUser; message: string }> {
  return requestJson("/api/auth/verify-otp", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}

export async function resendOtpCode(payload: {
  identifier: string;
  purpose: "signup_verify" | "password_reset";
}): Promise<{ ok: boolean; destinationHint: string; expiresAt?: string; message: string }> {
  return requestJson("/api/auth/resend-otp", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}

export async function loginUser(payload: {
  identifier: string;
  password: string;
}): Promise<
  | { mfaRequired: true; expiresAt: string; message: string }
  | { mfaRequired: false; user: AuthUser; expiresAt: string }
> {
  return requestJson("/api/auth/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}

export async function verifyAdminMfa(
  code: string
): Promise<{ user: AuthUser; mustChangePassword?: boolean; expiresAt: string }> {
  return requestJson("/api/auth/mfa/verify", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ code }),
  });
}

export async function logoutUser(): Promise<void> {
  await requestJson("/api/auth/logout", { method: "POST" });
}

export async function requestPasswordReset(identifier: string): Promise<{
  ok: boolean;
  channel: "email" | "whatsapp";
  destinationHint: string;
  expiresAt?: string;
  message: string;
}> {
  return requestJson("/api/auth/forgot-password", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ identifier }),
  });
}

export async function resetPasswordWithOtp(payload: {
  identifier: string;
  otp: string;
  newPassword: string;
  confirmPassword: string;
}): Promise<{ ok: boolean; message: string }> {
  return requestJson("/api/auth/reset-password", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}

export async function prepareAdminBootstrap(payload: {
  identifier: string;
  bootstrapToken?: string;
}): Promise<{ secret: string; otpAuthUri: string }> {
  return requestJson("/api/auth/bootstrap-admin/prepare", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}

export async function completeAdminBootstrap(payload: {
  fullName: string;
  identifier: string;
  password: string;
  confirmPassword: string;
  totpCode: string;
  bootstrapToken?: string;
}): Promise<{ user: AuthUser; expiresAt: string }> {
  return requestJson("/api/auth/bootstrap-admin", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}

export async function updateAccountProfile(fullName: string): Promise<{ user: AuthUser }> {
  return requestJson("/api/auth/account", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ fullName }),
  });
}

export async function changeAccountPassword(payload: {
  currentPassword: string;
  newPassword: string;
}): Promise<{ ok: boolean; user?: AuthUser; message: string }> {
  return requestJson("/api/auth/change-password", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}

export async function fetchAdminOverview(): Promise<AdminOverview> {
  return requestJson<AdminOverview>("/api/admin/overview");
}

export async function fetchAdminUsers(): Promise<{ users: AuthUser[]; stats: AdminUserStats }> {
  return requestJson("/api/admin/users");
}

export async function updateAdminUserStatus(
  userId: string,
  accountStatus: "active" | "suspended"
): Promise<{ user: AuthUser }> {
  return requestJson(`/api/admin/users/${encodeURIComponent(userId)}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ accountStatus }),
  });
}

export async function fetchAdminAuditLogs(): Promise<{ logs: AuthAuditLog[] }> {
  return requestJson("/api/admin/audit-logs");
}

