import type {
  AgentExecutionLog,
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

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  const data = (await res.json().catch(() => ({}))) as { error?: string } & T;
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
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
