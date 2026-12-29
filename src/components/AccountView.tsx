import { useState } from "react";
import { AlertTriangle, CheckCircle2, Loader2, LogOut, ShieldCheck, User } from "lucide-react";
import { changeAccountPassword, updateAccountProfile } from "../lib/api";
import type { AuthUser } from "../lib/types";

interface AccountViewProps {
  user: AuthUser;
  onUserUpdated: (user: AuthUser) => void;
  onLogout: () => Promise<void>;
  onGoToAdmin: () => void;
}

const INPUT_CLASS =
  "h-10 w-full rounded-md border border-rule-strong bg-paper px-3 text-sm text-ink placeholder:text-ink-subtle focus:border-cyan-accent focus:outline-none";

export function AccountView({ user, onUserUpdated, onLogout, onGoToAdmin }: AccountViewProps) {
  const [fullName, setFullName] = useState(user.fullName);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [savingProfile, setSavingProfile] = useState(false);
  const [savingPw, setSavingPw] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setMessage(null);
    setError(null);
    setSavingProfile(true);
    try {
      const res = await updateAccountProfile(fullName.trim());
      onUserUpdated(res.user);
      setMessage("Profile updated.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update profile.");
    } finally {
      setSavingProfile(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setMessage(null);
    setError(null);
    setSavingPw(true);
    try {
      const res = await changeAccountPassword({ currentPassword, newPassword });
      setCurrentPassword("");
      setNewPassword("");
      if (res.user) {
        onUserUpdated(res.user);
      }
      setMessage(res.message);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update password.");
    } finally {
      setSavingPw(false);
    }
  };

  return (
    <div className="mx-auto max-w-3xl space-y-8 py-4">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-rule pb-6">
        <div>
          <p className="text-xs font-medium uppercase tracking-[0.14em] text-cyan-accent">
            Account &amp; Security
          </p>
          <h1 className="mt-1 font-serif text-3xl font-semibold text-ink">{user.fullName}</h1>
          <p className="mt-1 text-sm text-ink-muted">{user.email ?? user.mobile}</p>
        </div>
        <div className="flex items-center gap-2.5">
          <span
            className={`rounded-md border px-2.5 py-1 font-mono text-xs font-medium ${
              user.role === "ADMIN"
                ? "border-cyan-accent/40 bg-lapis-soft text-cyan-accent"
                : "border-rule-strong bg-surface text-ink-muted"
            }`}
          >
            {user.role}
          </span>
          {user.role === "ADMIN" && !user.mustChangePassword && (
            <button
              type="button"
              onClick={onGoToAdmin}
              className="cursor-pointer rounded-md bg-lapis px-3.5 py-1.5 text-xs font-medium text-white hover:bg-lapis-hover"
            >
              Admin Dashboard
            </button>
          )}
        </div>
      </div>

      {user.mustChangePassword && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-md border border-amber-ink/40 bg-paper px-4 py-3 text-xs leading-relaxed text-amber-ink"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>
            <strong>Password change required:</strong> You signed in with a temporary password.
            Set a new permanent password below to unlock the Admin Dashboard and editorial tools.
          </span>
        </div>
      )}

      {message && (
        <div className="flex items-center gap-2 rounded-md border border-forest/40 bg-forest-soft px-4 py-2.5 text-xs text-forest-text">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{message}</span>
        </div>
      )}
      {error && (
        <div className="rounded-md border border-crimson/40 bg-crimson-soft px-4 py-2.5 text-xs text-crimson">
          {error}
        </div>
      )}

      {/* Security Summary */}
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="rounded-lg border border-rule bg-surface p-4">
          <p className="text-xs text-ink-subtle">Account status</p>
          <p className="mt-1 text-sm font-semibold capitalize text-forest-text">
            {user.accountStatus.replace("_", " ")}
          </p>
        </div>
        <div className="rounded-lg border border-rule bg-surface p-4">
          <p className="text-xs text-ink-subtle">Contact verified</p>
          <p className="mt-1 text-sm font-semibold text-ink">
            {user.emailVerified
              ? "Email verified"
              : user.mobileVerified
              ? "Mobile verified"
              : "Pending"}
          </p>
        </div>
        <div className="rounded-lg border border-rule bg-surface p-4">
          <p className="text-xs text-ink-subtle">Multi-factor auth</p>
          <p className="mt-1 flex items-center gap-1.5 text-sm font-semibold text-ink">
            <ShieldCheck className="h-4 w-4 text-cyan-accent" />
            {user.mfaEnabled ? "TOTP Enabled" : "Not enabled"}
          </p>
        </div>
      </section>

      {/* Profile Form */}
      <section className="rounded-lg border border-rule bg-surface p-6">
        <h2 className="flex items-center gap-2 font-serif text-lg font-semibold text-ink">
          <User className="h-4 w-4 text-cyan-accent" />
          Profile Details
        </h2>
        <form onSubmit={handleSaveProfile} className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-end">
          <div className="flex-1">
            <label htmlFor="acc-name" className="mb-1.5 block text-xs font-medium text-ink-muted">
              Full name
            </label>
            <input
              id="acc-name"
              type="text"
              required
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              className={INPUT_CLASS}
            />
          </div>
          <button
            type="submit"
            disabled={savingProfile}
            className="inline-flex h-10 cursor-pointer items-center justify-center gap-2 rounded-md bg-lapis px-5 text-xs font-medium text-white hover:bg-lapis-hover disabled:opacity-65"
          >
            {savingProfile && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            Save Profile
          </button>
        </form>
      </section>

      {/* Password Form */}
      <section className="rounded-lg border border-rule bg-surface p-6">
        <h2 className="font-serif text-lg font-semibold text-ink">Change Password</h2>
        <p className="mt-1 text-xs text-ink-muted">
          Updating your password automatically signs out other active devices.
        </p>
        <form onSubmit={handleChangePassword} className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="acc-cur-pw" className="mb-1.5 block text-xs font-medium text-ink-muted">
              Current password
            </label>
            <input
              id="acc-cur-pw"
              type="password"
              required
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              className={INPUT_CLASS}
            />
          </div>
          <div>
            <label htmlFor="acc-new-pw" className="mb-1.5 block text-xs font-medium text-ink-muted">
              New password (10+ chars, mixed + symbol)
            </label>
            <input
              id="acc-new-pw"
              type="password"
              required
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className={INPUT_CLASS}
            />
          </div>
          <div className="sm:col-span-2">
            <button
              type="submit"
              disabled={savingPw}
              className="inline-flex h-10 cursor-pointer items-center justify-center gap-2 rounded-md border border-rule-strong bg-paper px-5 text-xs font-medium text-ink hover:border-cyan-accent hover:text-cyan-accent disabled:opacity-65"
            >
              {savingPw && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              Update Password
            </button>
          </div>
        </form>
      </section>

      {/* Sign Out */}
      <section className="flex items-center justify-between rounded-lg border border-rule bg-surface p-5">
        <div>
          <p className="text-sm font-medium text-ink">Sign out of this session</p>
          <p className="text-xs text-ink-muted">
            Revokes your current HttpOnly session cookie immediately on the server.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void onLogout()}
          className="inline-flex cursor-pointer items-center gap-2 rounded-md border border-crimson/40 bg-crimson-soft px-4 py-2 text-xs font-medium text-crimson hover:bg-crimson/20"
        >
          <LogOut className="h-3.5 w-3.5" />
          Sign Out
        </button>
      </section>
    </div>
  );
}
