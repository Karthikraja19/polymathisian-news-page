import { useCallback, useEffect, useState } from "react";
import {
  Activity,
  ArrowRight,
  CheckCircle2,
  ClipboardCheck,
  Loader2,
  Newspaper,
  PenLine,
  Radio,
  ShieldCheck,
  Users,
} from "lucide-react";
import { fetchAdminAuditLogs, fetchAdminOverview, fetchAdminUsers, updateAdminUserStatus } from "../lib/api";
import type { AdminOverview, AuthAuditLog, AuthUser } from "../lib/types";
import { formatRelativeTime } from "../lib/format";

interface AdminDashboardViewProps {
  currentAdmin: AuthUser;
  onNavigateTab: (tab: "edition" | "wire" | "desk" | "queue" | "ops") => void;
}

export function AdminDashboardView({ currentAdmin, onNavigateTab }: AdminDashboardViewProps) {
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [users, setUsers] = useState<AuthUser[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuthAuditLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyUserId, setBusyUserId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    setError(null);
    try {
      const [ov, usr, aud] = await Promise.all([
        fetchAdminOverview(),
        fetchAdminUsers(),
        fetchAdminAuditLogs(),
      ]);
      setOverview(ov);
      setUsers(usr.users);
      setAuditLogs(aud.logs);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load admin dashboard.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleToggleStatus = async (target: AuthUser) => {
    const nextStatus = target.accountStatus === "suspended" ? "active" : "suspended";
    setBusyUserId(target.id);
    setError(null);
    try {
      const res = await updateAdminUserStatus(target.id, nextStatus);
      setUsers((prev) => prev.map((u) => (u.id === res.user.id ? res.user : u)));
      const aud = await fetchAdminAuditLogs();
      setAuditLogs(aud.logs);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update user status.");
    } finally {
      setBusyUserId(null);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center py-24 text-sm text-ink-muted">
        <Loader2 className="mr-2 h-4 w-4 animate-spin text-cyan-accent" />
        Loading newsroom command center...
      </div>
    );
  }

  const newsroom = overview?.newsroom;
  const userStats = overview?.users;

  const cards = [
    {
      title: "News Discovery",
      metric: newsroom?.totalClusters ?? 0,
      caption: `${newsroom?.totalArticles ?? 0} ingested items across ${newsroom?.feedsConfigured ?? 11} feeds`,
      cta: "Open Wire",
      icon: Radio,
      action: () => onNavigateTab("wire"),
    },
    {
      title: "Editorial Desk",
      metric: newsroom?.storiesCount ?? 0,
      caption: "Research, drafts, verification & QA workbench",
      cta: "Open Desk",
      icon: PenLine,
      action: () => onNavigateTab("desk"),
    },
    {
      title: "Approval Queue",
      metric: newsroom?.humanReviewCount ?? 0,
      caption: "Stories awaiting mandatory human sign-off",
      cta: "Review Queue",
      icon: ClipboardCheck,
      action: () => onNavigateTab("queue"),
    },
    {
      title: "Published Articles",
      metric: newsroom?.publishedCount ?? 0,
      caption: "Live stories on the public Edition",
      cta: "View Edition",
      icon: Newspaper,
      action: () => onNavigateTab("edition"),
    },
    {
      title: "System Operations",
      metric: `${newsroom?.healthyFeeds ?? 0}/${newsroom?.feedsConfigured ?? 11}`,
      caption: `Feeds healthy · Last sweep ${formatRelativeTime(newsroom?.lastFetchAt ?? null)}`,
      cta: "Open Ops",
      icon: Activity,
      action: () => onNavigateTab("ops"),
    },
    {
      title: "User Management",
      metric: userStats?.totalUsers ?? 0,
      caption: `${userStats?.viewers ?? 0} Viewers · ${userStats?.admins ?? 0} Admins`,
      cta: "Scroll below",
      icon: Users,
      action: () =>
        document.getElementById("admin-users-section")?.scrollIntoView({ behavior: "smooth" }),
    },
  ];

  return (
    <div className="space-y-10">
      <section className="flex flex-wrap items-end justify-between gap-4 border-b border-rule pb-6">
        <div>
          <p className="text-xs font-medium uppercase tracking-[0.14em] text-cyan-accent">
            Admin Command Center
          </p>
          <h1 className="mt-1 font-serif text-3xl font-semibold text-ink">
            Welcome back, {currentAdmin.fullName}
          </h1>
          <p className="mt-1 text-sm text-ink-muted">
            Full editorial control, system operations, user management, and security audit logs.
          </p>
        </div>
        <div className="inline-flex items-center gap-2 rounded-md border border-forest/40 bg-forest-soft px-3 py-1.5 text-xs font-medium text-forest-text">
          <ShieldCheck className="h-4 w-4" />
          MFA Verified Admin Session
        </div>
      </section>

      {error && (
        <div className="rounded-md border border-crimson/40 bg-crimson-soft px-4 py-3 text-xs text-crimson">
          {error}
        </div>
      )}

      {/* 6 Command Center Cards */}
      <section className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
        {cards.map((card) => {
          const Icon = card.icon;
          return (
            <div
              key={card.title}
              className="flex flex-col justify-between rounded-lg border border-rule bg-surface p-5 transition-colors hover:border-rule-strong"
            >
              <div>
                <div className="flex items-center justify-between">
                  <p className="text-xs font-medium text-ink-muted">{card.title}</p>
                  <Icon className="h-4 w-4 text-cyan-accent" />
                </div>
                <p className="mt-3 font-mono text-3xl font-semibold text-ink tabular-nums">
                  {card.metric}
                </p>
                <p className="mt-1 text-xs text-ink-subtle">{card.caption}</p>
              </div>
              <button
                type="button"
                onClick={card.action}
                className="mt-5 inline-flex cursor-pointer items-center gap-1.5 text-xs font-medium text-cyan-accent hover:text-ink"
              >
                {card.cta}
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
          );
        })}
      </section>

      {/* User Management Table */}
      <section id="admin-users-section" className="space-y-4">
        <div className="flex flex-wrap items-baseline justify-between gap-3 border-b border-rule pb-3">
          <h2 className="font-serif text-xl font-semibold text-ink">User Management</h2>
          <p className="text-xs text-ink-muted tabular-nums">
            {userStats?.activeUsers ?? 0} active · {userStats?.pendingUsers ?? 0} pending OTP ·{" "}
            {userStats?.suspendedUsers ?? 0} suspended
          </p>
        </div>

        <div className="overflow-x-auto rounded-lg border border-rule bg-surface">
          <table className="w-full min-w-[680px] text-left text-xs">
            <thead className="border-b border-rule text-ink-subtle">
              <tr>
                <th className="px-4 py-3 font-medium">Name</th>
                <th className="px-4 py-3 font-medium">Contact</th>
                <th className="px-4 py-3 font-medium">Role</th>
                <th className="px-4 py-3 font-medium">Status</th>
                <th className="px-4 py-3 font-medium">Last Login</th>
                <th className="px-4 py-3 text-right font-medium">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-rule">
              {users.map((u) => {
                const isSelf = u.id === currentAdmin.id;
                const isSuspended = u.accountStatus === "suspended";
                return (
                  <tr key={u.id} className="hover:bg-paper/40">
                    <td className="px-4 py-3 font-medium text-ink">
                      {u.fullName}
                      {isSelf && (
                        <span className="ml-2 text-[10px] text-cyan-accent">(You)</span>
                      )}
                    </td>
                    <td className="px-4 py-3 font-mono text-ink-muted">
                      {u.email ?? u.mobile}
                    </td>
                    <td className="px-4 py-3 font-mono text-ink">{u.role}</td>
                    <td className="px-4 py-3">
                      <span
                        className={`inline-flex items-center gap-1 capitalize ${
                          u.accountStatus === "active"
                            ? "text-forest-text"
                            : u.accountStatus === "suspended"
                            ? "text-crimson"
                            : "text-amber-ink"
                        }`}
                      >
                        {u.accountStatus === "active" && <CheckCircle2 className="h-3 w-3" />}
                        {u.accountStatus.replace("_", " ")}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-ink-subtle tabular-nums">
                      {u.lastLoginAt ? formatRelativeTime(u.lastLoginAt) : "Never"}
                    </td>
                    <td className="px-4 py-3 text-right">
                      {isSelf ? (
                        <span className="text-ink-subtle">—</span>
                      ) : (
                        <button
                          type="button"
                          disabled={busyUserId === u.id}
                          onClick={() => void handleToggleStatus(u)}
                          className={`cursor-pointer rounded border px-2.5 py-1 text-[11px] font-medium transition-colors disabled:opacity-50 ${
                            isSuspended
                              ? "border-forest/40 text-forest-text hover:bg-forest-soft"
                              : "border-crimson/40 text-crimson hover:bg-crimson-soft"
                          }`}
                        >
                          {busyUserId === u.id
                            ? "Saving..."
                            : isSuspended
                            ? "Reactivate"
                            : "Suspend"}
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Authentication & Editorial Security Audit Trail */}
      <section className="space-y-4">
        <div className="border-b border-rule pb-3">
          <h2 className="font-serif text-xl font-semibold text-ink">
            Security &amp; Editorial Audit Log
          </h2>
        </div>
        <div className="overflow-x-auto rounded-lg border border-rule bg-surface">
          <table className="w-full min-w-[640px] text-left text-xs">
            <thead className="border-b border-rule text-ink-subtle">
              <tr>
                <th className="px-4 py-3 font-medium">Event</th>
                <th className="px-4 py-3 font-medium">Role</th>
                <th className="px-4 py-3 font-medium">Outcome</th>
                <th className="px-4 py-3 font-medium">Detail</th>
                <th className="px-4 py-3 font-medium">Time</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-rule">
              {auditLogs.slice(0, 20).map((log) => (
                <tr key={log.id} className="hover:bg-paper/40">
                  <td className="px-4 py-2.5 font-mono text-ink">{log.eventType}</td>
                  <td className="px-4 py-2.5 font-mono text-ink-muted">
                    {log.actorRole ?? "—"}
                  </td>
                  <td
                    className={`px-4 py-2.5 font-medium ${
                      log.outcome === "ok"
                        ? "text-forest-text"
                        : log.outcome === "denied"
                        ? "text-amber-ink"
                        : "text-crimson"
                    }`}
                  >
                    {log.outcome}
                  </td>
                  <td className="px-4 py-2.5 text-ink-muted">
                    {[log.identifierHint, log.detail].filter(Boolean).join(" · ") || "—"}
                  </td>
                  <td className="px-4 py-2.5 text-ink-subtle tabular-nums">
                    {formatRelativeTime(log.createdAt)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
