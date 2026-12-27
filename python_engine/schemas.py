"""Pydantic schemas aligned with POLYMATHISIAN's src/lib/types.ts contract."""

from __future__ import annotations

from typing import Any, Dict, List, Literal, Optional
from pydantic import BaseModel, Field

Niche = Literal["Finance", "Technology", "Business"]
Region = Literal["Global", "India"]
SentimentLabel = Literal["positive", "negative", "neutral"]
ExecutionProvider = Literal["deterministic", "local_ollama", "local_transformers", "gemini"]

StoryStatus = Literal[
    "discovered",
    "clustered",
    "researching",
    "brief_submitted",
    "selected",
    "dropped",
    "drafting",
    "fact_checking",
    "revision_requested",
    "editor_qa",
    "human_review",
    "approved",
    "scheduled",
    "published",
    "updated",
    "retracted",
    "rejected",
]


class SentimentResult(BaseModel):
    label: SentimentLabel = "neutral"
    confidence: float = Field(ge=0.0, le=1.0, default=0.5)
    scores: Dict[SentimentLabel, float] = Field(
        default_factory=lambda: {"positive": 0.0, "negative": 0.0, "neutral": 1.0}
    )
    model: str = "ProsusAI/finbert"
    fallback_used: bool = False


class ClassificationResult(BaseModel):
    category: str = "Other"
    entities: List[str] = Field(default_factory=list)
    short_summary: str = ""
    confidence: float = Field(ge=0.0, le=1.0, default=0.7)
    provider: ExecutionProvider = "deterministic"
    model: str = "deterministic"


class ArticleRecord(BaseModel):
    id: str
    title: str
    url: str
    canonicalUrl: str
    source: str
    feedId: str
    niche: Niche
    region: Region
    category: str
    authorityScore: int
    publishedAt: Optional[str] = None
    fetchedAt: str
    summary: str = ""
    snapshotHash: str
    entities: List[str] = Field(default_factory=list)
    clusterId: str = ""
    # Hybrid AI enrichments (backwards-compatible optional fields)
    sentiment: Optional[SentimentResult] = None
    shortSummary: Optional[str] = None
    importanceScore: Optional[int] = None
    classifiedBy: Optional[str] = None


class StoryClusterRecord(BaseModel):
    id: str
    leadTitle: str
    leadArticleId: str
    niche: Niche
    region: Region
    category: str
    articleIds: List[str] = Field(default_factory=list)
    sourceCount: int = 1
    uniquePublishers: List[str] = Field(default_factory=list)
    entities: List[str] = Field(default_factory=list)
    latestAt: str
    newsworthinessScore: int
    briefedStoryId: Optional[str] = None
    avgSentiment: Optional[SentimentLabel] = None
    avgSentimentConfidence: Optional[float] = None


class FeedStatusRecord(BaseModel):
    id: str
    name: str
    url: str
    niche: Niche
    region: Region
    authorityScore: int
    description: str
    lastCheckedAt: Optional[str] = None
    lastStatus: Literal["ok", "error", "cooldown", "pending"] = "pending"
    lastItemCount: int = 0
    lastNewCount: int = 0
    lastError: Optional[str] = None
    consecutiveErrors: int = 0
    cooldownUntil: Optional[str] = None
    totalCollected: int = 0


class FetchLogRecord(BaseModel):
    id: str
    startedAt: str
    completedAt: str
    trigger: Literal["startup", "scheduled", "manual"]
    newCount: int
    duplicateCount: int
    errorCount: int
    skippedCount: int
    durationMs: int


class AgentLogRecord(BaseModel):
    id: str
    agentId: str
    agentName: str
    storyId: str
    model: str
    provider: ExecutionProvider = "deterministic"
    promptVersion: str = "py-v1.0"
    durationMs: int
    inputTokens: int = 0
    outputTokens: int = 0
    estimatedCostUsd: float = 0.0
    cacheHit: bool = False
    fallbackUsed: bool = False
    status: Literal["ok", "error"] = "ok"
    note: str = ""
    errorMessage: Optional[str] = None
    executedAt: str


class AiMonitoringMetrics(BaseModel):
    dailyBudgetUsd: float
    dailyRequestCap: int
    geminiRequestsToday: int
    geminiCostTodayUsd: float
    localRequestsToday: int
    deterministicRequestsToday: int
    cacheHitsToday: int
    fallbackCountToday: int
    totalInputTokens: int
    totalOutputTokens: int
    estimatedTotalCostUsd: float
    successCount: int
    errorCount: int
    localVsCloudPercent: int
    budgetExhausted: bool
    avgLatencyByModel: List[Dict[str, Any]] = Field(default_factory=list)
