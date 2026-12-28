import { useCallback, useEffect, useState } from "react";
import { ArrowUpRight, Check, Copy, RefreshCw } from "lucide-react";
import type {
  AgentExecutionLog,
  AgentManifest,
  AiMonitoringSummary,
  FeedStatus,
  FetchLog,
  LocalServiceStatus,
  NewsroomStats,
} from "../lib/types";
import { fetchLocalServiceStatus } from "../lib/api";
import { formatUtcTimestamp } from "../lib/format";

interface OpsViewProps {
  agents: AgentManifest[];
  agentLogs: AgentExecutionLog[];
  aiMonitoring?: AiMonitoringSummary;
  feeds: FeedStatus[];
  fetchLogs: FetchLog[];
  stats: NewsroomStats;
  isFetching: boolean;
  onFetchNow: (force?: boolean) => void;
}

const CONDA_SETUP = `# 1. Setup Python 3.11 Conda environment & local NLP models (no Gemini/GPT API)
.\\scripts\\setup_windows.ps1

# 2. Or start FastAPI (:8000) + Node.js (:3000) together
.\\scripts\\start_local.ps1

# Manual equivalents:
conda create -n polymathisian python=3.11 -y
conda activate polymathisian
pip install -r intelligence\\requirements.txt
python -m spacy download en_core_web_sm
ollama pull qwen2.5:3b
python scripts\\migrate_json_to_sqlite.py`;

export function OpsView({
  agents,
  agentLogs,
  aiMonitoring,
  feeds,
  fetchLogs,
  stats,
  isFetching,
  onFetchNow,
}: OpsViewProps) {
  const [copied, setCopied] = useState(false);
  const [localStatus, setLocalStatus] = useState<LocalServiceStatus | null>(null);
  const [checkingLocal, setCheckingLocal] = useState(false);

  const loadLocalStatus = useCallback(async () => {
    setCheckingLocal(true);
    try {
      const data = await fetchLocalServiceStatus();
      setLocalStatus(data);
    } catch {
      // Keep prior status if probe fails transiently.
    } finally {
      setCheckingLocal(false);
    }
  }, []);

  useEffect(() => {
    void loadLocalStatus();
  }, [loadLocalStatus]);

  const handleCopy = async () => {
    await navigator.clipboard.writeText(CONDA_SETUP);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="space-y-10">
      <div className="flex flex-col justify-between gap-4 border-b border-rule pb-8 sm:flex-row sm:items-end">
        <div>
          <p className="text-xs font-medium text-ink-muted">
            Operations · Local-First Intelligence, SQLite &amp; Circuit Breakers
          </p>
          <h1 className="mt-2 font-serif text-3xl font-semibold text-ink">
            Local AI &amp; Source Infrastructure
          </h1>
          <p className="mt-2 max-w-[64ch] text-[15px] leading-relaxed text-ink-muted">
            Zero external generative AI API dependency. Monitor SQLite persistence, FastAPI NLP
            (FinBERT, spaCy, MiniLM), Ollama Qwen 2.5 3B, processing jobs, and RSS circuit breakers.
          </p>
        </div>

        <button
          type="button"
          onClick={() => onFetchNow(true)}
          disabled={isFetching}
          className="inline-flex cursor-pointer items-center gap-2 rounded-md bg-lapis px-4 py-2.5 text-xs font-medium text-white whitespace-nowrap shrink-0 hover:bg-lapis-hover disabled:opacity-70"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${isFetching ? "animate-spin" : ""}`} />
          {isFetching ? "Fetching..." : "Force Full Sweep"}
        </button>
      </div>

      {/* Local-First Runtime Health */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-serif text-xl font-semibold text-ink">
            Local AI Runtime &amp; Processing Queue
          </h2>
          <button
            type="button"
            onClick={() => void loadLocalStatus()}
            disabled={checkingLocal}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-rule-strong bg-surface px-3 py-1.5 text-xs font-medium text-ink hover:bg-paper disabled:opacity-60"
          >
            <RefreshCw className={`h-3 w-3 ${checkingLocal ? "animate-spin" : ""}`} />
            {checkingLocal ? "Checking..." : "Check Services"}
          </button>
        </div>

        <div className="grid grid-cols-2 gap-4 rounded-lg border border-rule bg-surface p-5 md:grid-cols-3 lg:grid-cols-5">
          <div>
            <p className="text-[11px] font-medium text-ink-muted">Database (SQLite)</p>
            <p
              className={`mt-1 font-mono text-lg font-medium ${
                localStatus?.sqliteHealthy ? "text-forest-text" : "text-ink-muted"
              }`}
            >
              {localStatus ? (localStatus.sqliteHealthy ? "Healthy (WAL)" : "Error") : "Checking..."}
            </p>
            <p className="mt-0.5 truncate text-[11px] text-ink-subtle">data/newsroom.db</p>
          </div>
          <div>
            <p className="text-[11px] font-medium text-ink-muted">NLP Service (FastAPI)</p>
            <p
              className={`mt-1 font-mono text-lg font-medium ${
                localStatus?.nlpServiceHealthy ? "text-forest-text" : "text-amber-ink"
              }`}
            >
              {localStatus ? (localStatus.nlpServiceHealthy ? "Healthy" : "Fallback") : "Checking..."}
            </p>
            <p className="mt-0.5 truncate text-[11px] text-ink-subtle">
              {localStatus?.nlpServiceUrl ?? "http://127.0.0.1:8000"}
            </p>
          </div>
          <div>
            <p className="text-[11px] font-medium text-ink-muted">Ollama (Qwen 2.5 3B)</p>
            <p
              className={`mt-1 font-mono text-lg font-medium ${
                localStatus?.ollamaHealthy ? "text-forest-text" : "text-amber-ink"
              }`}
            >
              {localStatus
                ? localStatus.ollamaHealthy
                  ? localStatus.ollamaLoaded
                    ? "Loaded"
                    : "Ready"
                  : "Offline"
                : "Checking..."}
            </p>
            <p className="mt-0.5 truncate text-[11px] text-ink-subtle">
              {localStatus?.ollamaModel ?? "qwen2.5:3b"}
            </p>
          </div>
          <div>
            <p className="text-[11px] font-medium text-ink-muted">Pending Jobs</p>
            <p className="mt-1 font-mono text-2xl font-medium text-ink tabular-nums">
              {localStatus?.jobs.pending ?? 0}
            </p>
            <p className="mt-0.5 text-[11px] text-ink-subtle tabular-nums">
              {localStatus?.jobs.completed ?? 0} completed
            </p>
          </div>
          <div>
            <p className="text-[11px] font-medium text-ink-muted">Failed Jobs</p>
            <p
              className={`mt-1 font-mono text-2xl font-medium tabular-nums ${
                (localStatus?.jobs.failed ?? 0) > 0 ? "text-crimson" : "text-ink"
              }`}
            >
              {localStatus?.jobs.failed ?? 0}
            </p>
            <p className="mt-0.5 text-[11px] text-ink-subtle">0 external API keys</p>
          </div>
        </div>

        {localStatus && localStatus.models.length > 0 && (
          <div className="overflow-x-auto rounded-lg border border-rule bg-surface">
            <table className="w-full min-w-[600px] border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-rule bg-paper/60 font-medium text-ink-muted">
                  <th className="px-4 py-2.5">Model</th>
                  <th className="px-4 py-2.5">Role</th>
                  <th className="px-4 py-2.5">Device</th>
                  <th className="px-4 py-2.5">Status</th>
                  <th className="px-4 py-2.5">Mode</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-rule">
                {localStatus.models.map((m) => (
                  <tr key={m.name} className="hover:bg-paper/40">
                    <td className="px-4 py-2.5 font-mono text-cyan-accent">{m.name}</td>
                    <td className="px-4 py-2.5 text-ink">{m.role}</td>
                    <td className="px-4 py-2.5 font-mono text-ink-muted">{m.device}</td>
                    <td
                      className={`px-4 py-2.5 font-semibold capitalize ${
                        m.status === "loaded"
                          ? "text-forest-text"
                          : m.status === "not_loaded"
                          ? "text-ink"
                          : "text-amber-ink"
                      }`}
                    >
                      {m.status.replace("_", " ")}
                    </td>
                    <td className="px-4 py-2.5 text-ink-muted">{m.detail ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* AI Execution Metrics */}
      {aiMonitoring && (
        <section className="space-y-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="font-serif text-xl font-semibold text-ink">
              Execution Telemetry &amp; Zero-API Summary
            </h2>
            <p className="text-xs font-medium text-forest-text">
              Local-first mode — no paid generative AI API required
            </p>
          </div>

          <div className="grid grid-cols-2 gap-4 rounded-lg border border-rule bg-surface p-5 md:grid-cols-3 lg:grid-cols-6">
            <div>
              <p className="text-[11px] font-medium text-ink-muted">Local vs. Cloud</p>
              <p className="mt-1 font-mono text-2xl font-medium text-cyan-accent tabular-nums">
                {aiMonitoring.localVsCloudPercent}%
              </p>
              <p className="mt-0.5 text-[11px] text-ink-subtle tabular-nums">
                local / deterministic today
              </p>
            </div>
            <div>
              <p className="text-[11px] font-medium text-ink-muted">Gemini Today</p>
              <p className="mt-1 font-mono text-2xl font-medium text-ink tabular-nums">
                {aiMonitoring.geminiRequestsToday}
                <span className="text-sm text-ink-subtle">/{aiMonitoring.dailyRequestCap}</span>
              </p>
              <p className="mt-0.5 text-[11px] text-ink-subtle tabular-nums">
                {aiMonitoring.cacheHitsToday} cache hit(s)
              </p>
            </div>
            <div>
              <p className="text-[11px] font-medium text-ink-muted">Local / Det. Runs</p>
              <p className="mt-1 font-mono text-2xl font-medium text-ink tabular-nums">
                {aiMonitoring.localRequestsToday + aiMonitoring.deterministicRequestsToday}
              </p>
              <p className="mt-0.5 text-[11px] text-ink-subtle tabular-nums">
                {aiMonitoring.fallbackCountToday} fallback(s)
              </p>
            </div>
            <div>
              <p className="text-[11px] font-medium text-ink-muted">Daily Est. Cost</p>
              <p className="mt-1 font-mono text-2xl font-medium text-ink tabular-nums">
                ${aiMonitoring.geminiCostTodayUsd.toFixed(4)}
              </p>
              <p className="mt-0.5 text-[11px] text-ink-subtle tabular-nums">
                Cap ${aiMonitoring.dailyBudgetUsd.toFixed(2)}
              </p>
            </div>
            <div>
              <p className="text-[11px] font-medium text-ink-muted">Tokens Logged</p>
              <p className="mt-1 font-mono text-2xl font-medium text-ink tabular-nums">
                {(
                  (aiMonitoring.totalInputTokens + aiMonitoring.totalOutputTokens) /
                  1000
                ).toFixed(1)}
                k
              </p>
              <p className="mt-0.5 text-[11px] text-ink-subtle tabular-nums">
                In {(aiMonitoring.totalInputTokens / 1000).toFixed(1)}k · Out{" "}
                {(aiMonitoring.totalOutputTokens / 1000).toFixed(1)}k
              </p>
            </div>
            <div>
              <p className="text-[11px] font-medium text-ink-muted">Success / Error</p>
              <p className="mt-1 font-mono text-2xl font-medium text-ink tabular-nums">
                {aiMonitoring.successCount}
                <span className="text-sm text-ink-subtle">/{aiMonitoring.errorCount}</span>
              </p>
              <p className="mt-0.5 text-[11px] text-ink-subtle tabular-nums">
                Total est. ${aiMonitoring.estimatedTotalCostUsd.toFixed(4)}
              </p>
            </div>
          </div>

          {aiMonitoring.avgLatencyByModel.length > 0 && (
            <div className="overflow-x-auto rounded-lg border border-rule bg-surface">
              <table className="w-full min-w-[600px] border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-rule bg-paper/60 font-medium text-ink-muted">
                    <th className="px-4 py-2.5">Model</th>
                    <th className="px-4 py-2.5">Provider</th>
                    <th className="px-4 py-2.5 text-right">Runs</th>
                    <th className="px-4 py-2.5 text-right">Avg Latency</th>
                    <th className="px-4 py-2.5 text-right">Errors</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-rule">
                  {aiMonitoring.avgLatencyByModel.map((m) => (
                    <tr key={`${m.provider}:${m.model}`} className="hover:bg-paper/40">
                      <td className="px-4 py-2.5 font-mono text-cyan-accent">{m.model}</td>
                      <td className="px-4 py-2.5 capitalize text-ink-muted">
                        {m.provider.replace("_", " ")}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono text-ink tabular-nums">
                        {m.runs}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono text-ink tabular-nums">
                        {(m.avgDurationMs / 1000).toFixed(2)}s
                      </td>
                      <td
                        className={`px-4 py-2.5 text-right font-mono tabular-nums ${
                          m.errorCount > 0 ? "font-semibold text-crimson" : "text-ink-muted"
                        }`}
                      >
                        {m.errorCount}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {/* Declarative Agent Registry */}
      <section className="space-y-3">
        <h2 className="font-serif text-xl font-semibold text-ink">
          Declarative Agent Registry ({agents.length})
        </h2>
        <div className="overflow-x-auto rounded-lg border border-rule bg-surface">
          <table className="w-full min-w-[780px] border-collapse text-left">
            <thead>
              <tr className="border-b border-rule bg-paper/60 text-xs font-medium text-ink-muted">
                <th className="px-4 py-3">Agent</th>
                <th className="px-4 py-3">Niche</th>
                <th className="px-4 py-3">Model Tier</th>
                <th className="px-4 py-3">Thinking</th>
                <th className="px-4 py-3">Prompt</th>
                <th className="px-4 py-3">Schedule</th>
                <th className="px-4 py-3">Budget</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-rule text-xs">
              {agents.map((a) => (
                <tr key={a.id} className="hover:bg-paper/40">
                  <td className="px-4 py-3.5">
                    <p className="text-sm font-medium text-ink">{a.name}</p>
                    <p className="mt-0.5 text-ink-muted">{a.description}</p>
                  </td>
                  <td className="px-4 py-3.5 text-ink">{a.niche}</td>
                  <td className="px-4 py-3.5 font-mono text-cyan-accent">{a.model}</td>
                  <td className="px-4 py-3.5 font-mono text-ink-muted">{a.thinkingLevel}</td>
                  <td className="px-4 py-3.5 font-mono text-ink-muted">{a.promptVersion}</td>
                  <td className="px-4 py-3.5 text-ink-muted">{a.scheduleLabel}</td>
                  <td className="px-4 py-3.5 font-mono text-ink-muted tabular-nums">
                    {a.tokenBudgetLabel}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Real Agent Execution Telemetry */}
      <section className="space-y-3">
        <h2 className="font-serif text-xl font-semibold text-ink">Agent Execution Logs</h2>
        <div className="overflow-x-auto rounded-lg border border-rule bg-surface">
          {agentLogs.length === 0 ? (
            <p className="px-5 py-8 text-sm text-ink-muted">
              No agent executions recorded yet. Trigger Auto-Brief on the Wire or run a stage in the
              Desk to populate telemetry.
            </p>
          ) : (
            <table className="w-full min-w-[860px] border-collapse text-left">
              <thead>
                <tr className="border-b border-rule bg-paper/60 text-xs font-medium text-ink-muted">
                  <th className="px-4 py-3">Agent</th>
                  <th className="px-4 py-3">Provider / Model</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Latency</th>
                  <th className="px-4 py-3 text-right">Tokens</th>
                  <th className="px-4 py-3 text-right">Est. Cost</th>
                  <th className="px-4 py-3">Summary</th>
                  <th className="px-4 py-3">Time</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-rule text-xs">
                {agentLogs.map((log) => (
                  <tr key={log.id} className="hover:bg-paper/40">
                    <td className="px-4 py-3 font-medium text-ink">{log.agentName}</td>
                    <td className="px-4 py-3">
                      <p className="font-mono text-ink">{log.model}</p>
                      <p className="text-[11px] capitalize text-ink-subtle">
                        {(log.provider ?? "gemini").replace("_", " ")}
                        {log.cacheHit ? " · cache" : ""}
                        {log.fallbackUsed ? " · fallback" : ""}
                      </p>
                    </td>
                    <td
                      className={`px-4 py-3 font-semibold ${
                        log.status === "ok" ? "text-forest-text" : "text-crimson"
                      }`}
                    >
                      {log.status === "ok" ? "OK" : "Error"}
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-ink tabular-nums">
                      {(log.durationMs / 1000).toFixed(1)}s
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-ink-muted tabular-nums">
                      {log.inputTokens || log.outputTokens
                        ? `${log.inputTokens ?? 0}/${log.outputTokens ?? 0}`
                        : "—"}
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-ink-muted tabular-nums">
                      {typeof log.estimatedCostUsd === "number"
                        ? `$${log.estimatedCostUsd.toFixed(4)}`
                        : "—"}
                    </td>
                    <td className="px-4 py-3 text-ink-muted">
                      {log.errorMessage ? (
                        <span className="text-crimson">{log.errorMessage}</span>
                      ) : (
                        log.note
                      )}
                    </td>
                    <td className="px-4 py-3 font-mono text-ink-subtle tabular-nums whitespace-nowrap">
                      {formatUtcTimestamp(log.executedAt)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </section>

      {/* Feed Health & Circuit Breakers */}
      <section className="space-y-3">
        <div className="flex items-baseline justify-between gap-4">
          <h2 className="font-serif text-xl font-semibold text-ink">
            Approved Source Feeds ({feeds.length})
          </h2>
          <p className="text-xs text-ink-muted tabular-nums">
            Next scheduled sweep: {formatUtcTimestamp(stats.nextScheduledFetchAt)}
          </p>
        </div>
        <div className="overflow-x-auto rounded-lg border border-rule bg-surface">
          <table className="w-full min-w-[820px] border-collapse text-left">
            <thead>
              <tr className="border-b border-rule bg-paper/60 text-xs font-medium text-ink-muted">
                <th className="px-4 py-3">Source</th>
                <th className="px-4 py-3">Niche</th>
                <th className="px-4 py-3">Region</th>
                <th className="px-4 py-3 text-right">Auth</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">New</th>
                <th className="px-4 py-3 text-right">Total</th>
                <th className="px-4 py-3">Last Checked</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-rule text-xs">
              {feeds.map((feed) => (
                <tr key={feed.id} className="hover:bg-paper/40">
                  <td className="px-4 py-3.5">
                    <a
                      href={feed.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-sm font-medium text-ink hover:text-cyan-accent"
                    >
                      <span>{feed.name}</span>
                      <ArrowUpRight className="h-3.5 w-3.5 shrink-0 text-ink-subtle" />
                    </a>
                    {feed.lastError && (
                      <p className="mt-1 text-xs text-crimson">
                        {feed.lastError}
                        {feed.cooldownUntil
                          ? ` · circuit open until ${formatUtcTimestamp(feed.cooldownUntil)}`
                          : ""}
                      </p>
                    )}
                  </td>
                  <td className="px-4 py-3.5 text-ink">{feed.niche}</td>
                  <td className="px-4 py-3.5 text-ink-muted">{feed.region}</td>
                  <td className="px-4 py-3.5 text-right font-mono text-ink tabular-nums">
                    {feed.authorityScore}
                  </td>
                  <td className="px-4 py-3.5 font-semibold">
                    <span
                      className={
                        feed.lastStatus === "ok"
                          ? "text-forest-text"
                          : feed.lastStatus === "cooldown"
                          ? "text-amber-ink"
                          : feed.lastStatus === "error"
                          ? "text-crimson"
                          : "text-ink-subtle"
                      }
                    >
                      {feed.lastStatus === "ok"
                        ? "Healthy"
                        : feed.lastStatus === "cooldown"
                        ? "Cooldown"
                        : feed.lastStatus === "error"
                        ? "Error"
                        : "Pending"}
                    </span>
                  </td>
                  <td className="px-4 py-3.5 text-right font-mono text-ink tabular-nums">
                    {feed.lastNewCount}
                  </td>
                  <td className="px-4 py-3.5 text-right font-mono text-ink tabular-nums">
                    {feed.totalCollected}
                  </td>
                  <td className="px-4 py-3.5 font-mono text-ink-subtle tabular-nums whitespace-nowrap">
                    {formatUtcTimestamp(feed.lastCheckedAt)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Collection Runs */}
      <section className="space-y-3">
        <h2 className="font-serif text-xl font-semibold text-ink">Ingestion Run History</h2>
        <div className="overflow-x-auto rounded-lg border border-rule bg-surface">
          {fetchLogs.length === 0 ? (
            <p className="px-5 py-8 text-sm text-ink-muted">No runs logged yet.</p>
          ) : (
            <table className="w-full min-w-[680px] border-collapse text-left">
              <thead>
                <tr className="border-b border-rule bg-paper/60 text-xs font-medium text-ink-muted">
                  <th className="px-4 py-3">Run ID</th>
                  <th className="px-4 py-3">Trigger</th>
                  <th className="px-4 py-3 text-right">New</th>
                  <th className="px-4 py-3 text-right">Dupes</th>
                  <th className="px-4 py-3 text-right">Errors</th>
                  <th className="px-4 py-3 text-right">Skipped</th>
                  <th className="px-4 py-3 text-right">Duration</th>
                  <th className="px-4 py-3">Completed</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-rule text-xs">
                {fetchLogs.map((log) => (
                  <tr key={log.id} className="hover:bg-paper/40">
                    <td className="px-4 py-3 font-mono text-ink-muted">{log.id}</td>
                    <td className="px-4 py-3 capitalize text-ink">{log.trigger}</td>
                    <td className="px-4 py-3 text-right font-mono text-ink tabular-nums">
                      {log.newCount}
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-ink-muted tabular-nums">
                      {log.duplicateCount}
                    </td>
                    <td
                      className={`px-4 py-3 text-right font-mono tabular-nums ${
                        log.errorCount > 0 ? "font-semibold text-crimson" : "text-ink-muted"
                      }`}
                    >
                      {log.errorCount}
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-ink-muted tabular-nums">
                      {log.skippedCount}
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-ink-muted tabular-nums">
                      {(log.durationMs / 1000).toFixed(1)}s
                    </td>
                    <td className="px-4 py-3 font-mono text-ink-subtle tabular-nums whitespace-nowrap">
                      {formatUtcTimestamp(log.completedAt)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </section>

      {/* Local Python Companion Reference */}
      <section className="space-y-3 rounded-lg border border-rule bg-surface p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="font-serif text-xl font-semibold text-ink">
              Local Windows 11 Setup (Python 3.11 + FastAPI + Ollama Qwen)
            </h2>
            <p className="mt-1 text-sm text-ink-muted">
              Run these commands in PowerShell inside your repository folder using Miniconda.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void handleCopy()}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-rule-strong bg-paper px-3 py-1.5 text-xs font-medium text-ink whitespace-nowrap hover:bg-rule/40"
          >
            {copied ? <Check className="h-3.5 w-3.5 text-forest-text" /> : <Copy className="h-3.5 w-3.5" />}
            {copied ? "Copied" : "Copy PowerShell"}
          </button>
        </div>
        <pre className="overflow-x-auto rounded-md border border-rule bg-paper px-4 py-3.5 font-mono text-xs leading-relaxed text-ink">
          <code>{CONDA_SETUP}</code>
        </pre>
      </section>
    </div>
  );
}
