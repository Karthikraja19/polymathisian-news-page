import { useEffect, useState } from "react";
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Lock,
  Mail,
  ShieldCheck,
} from "lucide-react";
import {
  ApiError,
  completeAdminBootstrap,
  loginUser,
  prepareAdminBootstrap,
  registerReader,
  requestPasswordReset,
  resendOtpCode,
  resetPasswordWithOtp,
  verifyAdminMfa,
  verifyOtpCode,
} from "../lib/api";
import type { AuthStatus, AuthUser } from "../lib/types";

export type AuthRoute =
  | "login"
  | "signup"
  | "verify-otp"
  | "forgot-password"
  | "reset-password"
  | "admin-setup";

interface AuthPagesProps {
  mode: AuthRoute;
  authStatus: AuthStatus | null;
  onNavigate: (path: string) => void;
  onAuthenticated: (user: AuthUser) => void;
  onRefreshAuth: () => Promise<void>;
}

const INPUT_CLASS =
  "h-11 w-full rounded-md border border-rule-strong bg-paper px-3.5 text-sm text-ink placeholder:text-ink-subtle transition-colors focus:border-cyan-accent focus:outline-none focus:ring-2 focus:ring-cyan-accent/25";

const LABEL_CLASS = "mb-1.5 block text-xs font-medium text-ink-muted";

function PasswordChecks({ password }: { password: string }) {
  const checks = [
    { ok: password.length >= 10, label: "10+ characters" },
    { ok: /[A-Z]/.test(password) && /[a-z]/.test(password), label: "Upper & lowercase" },
    { ok: /\d/.test(password), label: "Number" },
    { ok: /[^A-Za-z0-9]/.test(password), label: "Symbol" },
  ];
  return (
    <div className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 text-[11px]">
      {checks.map((c) => (
        <span
          key={c.label}
          className={`flex items-center gap-1.5 ${c.ok ? "text-forest-text" : "text-ink-subtle"}`}
        >
          <span
            className={`inline-block h-1.5 w-1.5 rounded-full ${
              c.ok ? "bg-forest-text" : "bg-rule-strong"
            }`}
          />
          {c.label}
        </span>
      ))}
    </div>
  );
}

export function AuthPages({
  mode,
  authStatus,
  onNavigate,
  onAuthenticated,
  onRefreshAuth,
}: AuthPagesProps) {
  const [fullName, setFullName] = useState("");
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);

  const [otp, setOtp] = useState("");
  const [otpHint, setOtpHint] = useState("");
  const [otpChannel, setOtpChannel] = useState<"email" | "whatsapp" | null>(null);
  const [otpExpiresAt, setOtpExpiresAt] = useState<string | null>(null);
  const [resendCooldown, setResendCooldown] = useState(0);

  const [mfaStep, setMfaStep] = useState(false);
  const [mfaCode, setMfaCode] = useState("");

  // First-run Admin Setup state (available strictly when zero ADMIN accounts exist).
  const [bootstrapToken, setBootstrapToken] = useState("");
  const [bootstrapSecret, setBootstrapSecret] = useState<string | null>(null);
  const [bootstrapUri, setBootstrapUri] = useState<string | null>(null);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    setError(null);
    setNotice(null);
    if (mode !== "login") setMfaStep(false);
    if (mode === "admin-setup" && !identifier) {
      setIdentifier("admin@polymathisian.com");
    }
  }, [mode]);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const t = window.setInterval(() => {
      setResendCooldown((v) => Math.max(0, v - 1));
    }, 1000);
    return () => window.clearInterval(t);
  }, [resendCooldown]);

  const emailReady = authStatus?.otpChannels.emailConfigured ?? false;
  const whatsappReady = authStatus?.otpChannels.whatsappConfigured ?? false;
  const showAdminSetupLink = authStatus !== null && !authStatus.adminExists;

  const isMobileInput = identifier.trim().length > 0 && !identifier.includes("@");

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      const res = await loginUser({ identifier: identifier.trim(), password });
      if (res.mfaRequired) {
        setMfaStep(true);
        setMfaCode("");
        setNotice(res.message);
        return;
      }
      onAuthenticated(res.user);
    } catch (err) {
      if (err instanceof ApiError && err.code === "VERIFICATION_REQUIRED") {
        setOtpChannel(err.channel ?? null);
        setNotice("Your account needs OTP verification before signing in.");
        onNavigate("/verify-otp");
        return;
      }
      setError(err instanceof Error ? err.message : "Sign-in failed.");
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyMfa = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const res = await verifyAdminMfa(mfaCode.trim());
      onAuthenticated(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Invalid authenticator code.");
    } finally {
      setBusy(false);
    }
  };

  const handleSignup = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    if (password !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }
    setBusy(true);
    try {
      const res = await registerReader({
        fullName: fullName.trim(),
        identifier: identifier.trim(),
        password,
        confirmPassword,
      });
      setOtpChannel(res.channel);
      setOtpHint(res.destinationHint);
      setOtpExpiresAt(res.expiresAt ?? null);
      setResendCooldown(60);
      setOtp("");
      setNotice(res.message);
      onNavigate("/verify-otp");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Registration failed.");
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      const res = await verifyOtpCode({ identifier: identifier.trim(), otp: otp.trim() });
      setNotice(res.message);
      setPassword("");
      setConfirmPassword("");
      onNavigate("/login");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Verification failed.");
    } finally {
      setBusy(false);
    }
  };

  const handleResend = async (purpose: "signup_verify" | "password_reset") => {
    setError(null);
    setNotice(null);
    if (!identifier.trim()) {
      setError("Enter your registered email address or mobile number first.");
      return;
    }
    setBusy(true);
    try {
      const res = await resendOtpCode({ identifier: identifier.trim(), purpose });
      setOtpHint(res.destinationHint);
      setOtpExpiresAt(res.expiresAt ?? null);
      setResendCooldown(60);
      setNotice(res.message);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not resend OTP.");
    } finally {
      setBusy(false);
    }
  };

  const handleForgotPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      const res = await requestPasswordReset(identifier.trim());
      setOtpChannel(res.channel);
      setOtpHint(res.destinationHint);
      setOtpExpiresAt(res.expiresAt ?? null);
      setResendCooldown(60);
      setOtp("");
      setNotice(res.message);
      onNavigate("/reset-password");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to request password reset.");
    } finally {
      setBusy(false);
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    if (password !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }
    setBusy(true);
    try {
      const res = await resetPasswordWithOtp({
        identifier: identifier.trim(),
        otp: otp.trim(),
        newPassword: password,
        confirmPassword,
      });
      setPassword("");
      setConfirmPassword("");
      setOtp("");
      setNotice(res.message);
      onNavigate("/login");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Password reset failed.");
    } finally {
      setBusy(false);
    }
  };

  const handlePrepareAdmin = async () => {
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      const res = await prepareAdminBootstrap({
        identifier: identifier.trim(),
        bootstrapToken: bootstrapToken.trim() || undefined,
      });
      setBootstrapSecret(res.secret);
      setBootstrapUri(res.otpAuthUri);
      setNotice(
        "Add the MFA secret below to your authenticator app, then enter the live 6-digit code to finish setup."
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not generate MFA secret.");
    } finally {
      setBusy(false);
    }
  };

  const handleCompleteAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (password !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }
    setBusy(true);
    try {
      const res = await completeAdminBootstrap({
        fullName: fullName.trim(),
        identifier: identifier.trim(),
        password,
        confirmPassword,
        totpCode: mfaCode.trim(),
        bootstrapToken: bootstrapToken.trim() || undefined,
      });
      await onRefreshAuth();
      onAuthenticated(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not complete admin setup.");
    } finally {
      setBusy(false);
    }
  };

  const channelNotice = (
    <div className="rounded-md border border-rule bg-paper px-3.5 py-2.5 text-xs text-ink-muted">
      <div className="flex items-center justify-between gap-2">
        <span>Email OTP</span>
        <span className={emailReady ? "text-forest-text" : "text-amber-ink"}>
          {emailReady ? "Configured" : "Not configured"}
        </span>
      </div>
      <div className="mt-1 flex items-center justify-between gap-2">
        <span>WhatsApp OTP</span>
        <span className={whatsappReady ? "text-forest-text" : "text-amber-ink"}>
          {whatsappReady ? "Configured" : "Requires WhatsApp Business API"}
        </span>
      </div>
    </div>
  );

  return (
    <div className="mx-auto max-w-5xl py-6 lg:py-12">
      <div className="mb-6">
        <button
          type="button"
          onClick={() => onNavigate("/edition")}
          className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-medium text-ink-muted transition-colors hover:text-ink"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to Public Edition
        </button>
      </div>

      <div className="grid grid-cols-1 overflow-hidden rounded-xl border border-rule bg-surface lg:grid-cols-12">
        {/* Left Broadsheet Brand Column */}
        <aside className="flex flex-col justify-between border-b border-rule bg-[#070c16] p-8 lg:col-span-5 lg:border-b-0 lg:border-r lg:p-10">
          <div>
            <p className="font-sans text-xl font-semibold tracking-[0.22em] text-ink">
              POLYMATHISIAN
            </p>
            <p className="mt-2 font-serif text-base italic text-cyan-accent">
              One Intelligence. Every Perspective.
            </p>
            <div className="mt-8 space-y-5 text-sm leading-relaxed text-ink-muted">
              <p>
                Independent financial intelligence covering central banks, Indian and global
                markets, technology, and corporate developments.
              </p>
              <div className="space-y-3 border-t border-rule pt-6 text-xs">
                <div className="flex items-start gap-2.5">
                  <Lock className="mt-0.5 h-4 w-4 shrink-0 text-cyan-accent" />
                  <span>Argon2id password hashing and HttpOnly session cookies.</span>
                </div>
                <div className="flex items-start gap-2.5">
                  <Mail className="mt-0.5 h-4 w-4 shrink-0 text-cyan-accent" />
                  <span>
                    Channel-strict OTP verification — no simulated codes and no silent fallbacks.
                  </span>
                </div>
                <div className="flex items-start gap-2.5">
                  <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-cyan-accent" />
                  <span>
                    Server-enforced Viewer &amp; Admin RBAC with mandatory MFA for editorial admins.
                  </span>
                </div>
              </div>
            </div>
          </div>

          <p className="mt-10 text-[11px] leading-relaxed text-ink-subtle">
            Public registration always creates a read-only{" "}
            <strong className="text-ink-muted">Viewer</strong> account. Administrative access is
            provisioned strictly through protected server controls.
          </p>
        </aside>

        {/* Right Form Column */}
        <section className="p-8 lg:col-span-7 lg:p-10">
          {error && (
            <div
              role="alert"
              className="mb-5 flex items-start gap-2.5 rounded-md border border-crimson/40 bg-crimson-soft px-3.5 py-2.5 text-xs leading-relaxed text-crimson"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {notice && (
            <div className="mb-5 flex items-start gap-2.5 rounded-md border border-forest/40 bg-forest-soft px-3.5 py-2.5 text-xs leading-relaxed text-forest-text">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{notice}</span>
            </div>
          )}

          {/* SIGN IN */}
          {mode === "login" && !mfaStep && (
            <div>
              <h1 className="font-serif text-2xl font-semibold text-ink">Sign in</h1>
              <p className="mt-1.5 text-sm text-ink-muted">
                Enter your registered email address or mobile number to continue.
              </p>
              <form onSubmit={handleLogin} className="mt-6 space-y-4">
                <div>
                  <label htmlFor="login-identifier" className={LABEL_CLASS}>
                    Email address or mobile number
                  </label>
                  <input
                    id="login-identifier"
                    type="text"
                    autoComplete="username"
                    required
                    value={identifier}
                    onChange={(e) => setIdentifier(e.target.value)}
                    placeholder="viewer@example.com or +919876543210"
                    className={INPUT_CLASS}
                  />
                </div>
                <div>
                  <div className="mb-1.5 flex items-center justify-between">
                    <label htmlFor="login-password" className="text-xs font-medium text-ink-muted">
                      Password
                    </label>
                    <button
                      type="button"
                      onClick={() => onNavigate("/forgot-password")}
                      className="cursor-pointer text-xs font-medium text-cyan-accent hover:text-ink"
                    >
                      Forgot password?
                    </button>
                  </div>
                  <div className="relative">
                    <input
                      id="login-password"
                      type={showPassword ? "text" : "password"}
                      autoComplete="current-password"
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Enter your password"
                      className={`${INPUT_CLASS} pr-10`}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      aria-label={showPassword ? "Hide password" : "Show password"}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 cursor-pointer text-ink-subtle hover:text-ink"
                    >
                      {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>
                <button
                  type="submit"
                  disabled={busy}
                  className="inline-flex h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-md bg-lapis text-sm font-medium text-white transition-colors hover:bg-lapis-hover disabled:cursor-not-allowed disabled:opacity-65"
                >
                  {busy && <Loader2 className="h-4 w-4 animate-spin" />}
                  Sign In
                </button>
              </form>

              <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-rule pt-5 text-xs text-ink-muted">
                <span>
                  New to POLYMATHISIAN?{" "}
                  <button
                    type="button"
                    onClick={() => onNavigate("/signup")}
                    className="cursor-pointer font-semibold text-cyan-accent hover:text-ink"
                  >
                    Create Account
                  </button>
                </span>
                {showAdminSetupLink && (
                  <button
                    type="button"
                    onClick={() => onNavigate("/admin-setup")}
                    className="inline-flex cursor-pointer items-center gap-1 font-medium text-amber-ink hover:text-ink"
                  >
                    <KeyRound className="h-3.5 w-3.5" />
                    First-run Admin Setup
                  </button>
                )}
              </div>
            </div>
          )}

          {/* ADMIN MFA STEP */}
          {mode === "login" && mfaStep && (
            <div>
              <h1 className="font-serif text-2xl font-semibold text-ink">
                Two-Factor Verification
              </h1>
              <p className="mt-1.5 text-sm text-ink-muted">
                Enter the 6-digit code from your authenticator app to open the editorial workspace.
              </p>
              <form onSubmit={handleVerifyMfa} className="mt-6 space-y-4">
                <div>
                  <label htmlFor="mfa-code" className={LABEL_CLASS}>
                    Authenticator code
                  </label>
                  <input
                    id="mfa-code"
                    type="text"
                    inputMode="numeric"
                    pattern="\d{6}"
                    maxLength={6}
                    required
                    value={mfaCode}
                    onChange={(e) => setMfaCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                    placeholder="000000"
                    className={`${INPUT_CLASS} text-center font-mono text-lg tracking-[0.4em] tabular-nums`}
                  />
                </div>
                <button
                  type="submit"
                  disabled={busy || mfaCode.length !== 6}
                  className="inline-flex h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-md bg-lapis text-sm font-medium text-white transition-colors hover:bg-lapis-hover disabled:opacity-65"
                >
                  {busy && <Loader2 className="h-4 w-4 animate-spin" />}
                  Verify &amp; Enter Dashboard
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMfaStep(false);
                    setMfaCode("");
                  }}
                  className="w-full cursor-pointer text-xs font-medium text-ink-muted hover:text-ink"
                >
                  Back to password sign-in
                </button>
              </form>
            </div>
          )}

          {/* SIGN UP */}
          {mode === "signup" && (
            <div>
              <h1 className="font-serif text-2xl font-semibold text-ink">Create Viewer Account</h1>
              <p className="mt-1.5 text-sm text-ink-muted">
                Optional read-only account. Public Edition stories are always open without signing in.
              </p>

              <div className="mt-4">{channelNotice}</div>

              <form onSubmit={handleSignup} className="mt-5 space-y-4">
                <div>
                  <label htmlFor="signup-name" className={LABEL_CLASS}>
                    Full name
                  </label>
                  <input
                    id="signup-name"
                    type="text"
                    autoComplete="name"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Aarav Mehta"
                    className={INPUT_CLASS}
                  />
                </div>
                <div>
                  <label htmlFor="signup-identifier" className={LABEL_CLASS}>
                    Email address or mobile number
                  </label>
                  <input
                    id="signup-identifier"
                    type="text"
                    autoComplete="email"
                    required
                    value={identifier}
                    onChange={(e) => setIdentifier(e.target.value)}
                    placeholder="you@example.com or +919876543210"
                    className={INPUT_CLASS}
                  />
                  {isMobileInput && !whatsappReady && (
                    <p className="mt-1.5 text-xs text-amber-ink">
                      WhatsApp OTP delivery is not configured yet on this server.
                    </p>
                  )}
                </div>
                <div>
                  <label htmlFor="signup-password" className={LABEL_CLASS}>
                    Password
                  </label>
                  <input
                    id="signup-password"
                    type={showPassword ? "text" : "password"}
                    autoComplete="new-password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Create a strong password"
                    className={INPUT_CLASS}
                  />
                  <PasswordChecks password={password} />
                </div>
                <div>
                  <label htmlFor="signup-confirm" className={LABEL_CLASS}>
                    Confirm password
                  </label>
                  <input
                    id="signup-confirm"
                    type={showPassword ? "text" : "password"}
                    autoComplete="new-password"
                    required
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Re-enter password"
                    className={INPUT_CLASS}
                  />
                </div>
                <button
                  type="submit"
                  disabled={busy}
                  className="inline-flex h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-md bg-lapis text-sm font-medium text-white transition-colors hover:bg-lapis-hover disabled:opacity-65"
                >
                  {busy && <Loader2 className="h-4 w-4 animate-spin" />}
                  Create Account &amp; Send OTP
                </button>
              </form>

              <p className="mt-6 border-t border-rule pt-5 text-xs text-ink-muted">
                Already have an account?{" "}
                <button
                  type="button"
                  onClick={() => onNavigate("/login")}
                  className="cursor-pointer font-semibold text-cyan-accent hover:text-ink"
                >
                  Sign In
                </button>
              </p>
            </div>
          )}

          {/* VERIFY OTP */}
          {mode === "verify-otp" && (
            <div>
              <h1 className="font-serif text-2xl font-semibold text-ink">Verify OTP</h1>
              <p className="mt-1.5 text-sm text-ink-muted">
                {otpHint
                  ? `Enter the 6-digit code sent ${otpChannel === "whatsapp" ? "via WhatsApp " : ""}to ${otpHint}.`
                  : "Enter your registered contact and the 6-digit verification code."}
              </p>
              {otpExpiresAt && (
                <p className="mt-2 font-mono text-[11px] text-ink-subtle tabular-nums">
                  Expires at {new Date(otpExpiresAt).toLocaleTimeString()}
                </p>
              )}
              <form onSubmit={handleVerifyOtp} className="mt-6 space-y-4">
                <div>
                  <label htmlFor="otp-identifier" className={LABEL_CLASS}>
                    Registered email or mobile
                  </label>
                  <input
                    id="otp-identifier"
                    type="text"
                    required
                    value={identifier}
                    onChange={(e) => setIdentifier(e.target.value)}
                    placeholder="you@example.com or +919876543210"
                    className={INPUT_CLASS}
                  />
                </div>
                <div>
                  <label htmlFor="otp-code" className={LABEL_CLASS}>
                    6-digit verification code
                  </label>
                  <input
                    id="otp-code"
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    required
                    value={otp}
                    onChange={(e) => setOtp(e.target.value.replace(/\D/g, "").slice(0, 6))}
                    placeholder="000000"
                    className={`${INPUT_CLASS} text-center font-mono text-lg tracking-[0.4em] tabular-nums`}
                  />
                </div>
                <button
                  type="submit"
                  disabled={busy || otp.length !== 6}
                  className="inline-flex h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-md bg-lapis text-sm font-medium text-white transition-colors hover:bg-lapis-hover disabled:opacity-65"
                >
                  {busy && <Loader2 className="h-4 w-4 animate-spin" />}
                  Verify &amp; Activate Account
                </button>
              </form>

              <div className="mt-5 flex items-center justify-between text-xs text-ink-muted">
                <button
                  type="button"
                  disabled={busy || resendCooldown > 0}
                  onClick={() => void handleResend("signup_verify")}
                  className="cursor-pointer font-medium text-cyan-accent hover:text-ink disabled:cursor-not-allowed disabled:text-ink-subtle"
                >
                  {resendCooldown > 0 ? `Resend OTP in ${resendCooldown}s` : "Resend OTP"}
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate("/login")}
                  className="cursor-pointer hover:text-ink"
                >
                  Back to Sign In
                </button>
              </div>
            </div>
          )}

          {/* FORGOT PASSWORD */}
          {mode === "forgot-password" && (
            <div>
              <h1 className="font-serif text-2xl font-semibold text-ink">Reset password</h1>
              <p className="mt-1.5 text-sm text-ink-muted">
                Enter your registered email address or mobile number to receive a reset OTP.
              </p>
              <div className="mt-4">{channelNotice}</div>
              <form onSubmit={handleForgotPassword} className="mt-5 space-y-4">
                <div>
                  <label htmlFor="forgot-identifier" className={LABEL_CLASS}>
                    Registered email or mobile number
                  </label>
                  <input
                    id="forgot-identifier"
                    type="text"
                    required
                    value={identifier}
                    onChange={(e) => setIdentifier(e.target.value)}
                    placeholder="you@example.com or +919876543210"
                    className={INPUT_CLASS}
                  />
                </div>
                <button
                  type="submit"
                  disabled={busy}
                  className="inline-flex h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-md bg-lapis text-sm font-medium text-white transition-colors hover:bg-lapis-hover disabled:opacity-65"
                >
                  {busy && <Loader2 className="h-4 w-4 animate-spin" />}
                  Send Reset OTP
                </button>
              </form>
              <div className="mt-5 flex items-center justify-between text-xs text-ink-muted">
                <button
                  type="button"
                  onClick={() => onNavigate("/reset-password")}
                  className="cursor-pointer text-cyan-accent hover:text-ink"
                >
                  Already have an OTP?
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate("/login")}
                  className="cursor-pointer hover:text-ink"
                >
                  Back to Sign In
                </button>
              </div>
            </div>
          )}

          {/* RESET PASSWORD */}
          {mode === "reset-password" && (
            <div>
              <h1 className="font-serif text-2xl font-semibold text-ink">Set a new password</h1>
              <p className="mt-1.5 text-sm text-ink-muted">
                {otpHint
                  ? `Enter the 6-digit code sent to ${otpHint} along with your new password.`
                  : "Enter your registered contact, OTP code, and new password."}
              </p>
              <form onSubmit={handleResetPassword} className="mt-5 space-y-4">
                <div>
                  <label htmlFor="reset-identifier" className={LABEL_CLASS}>
                    Registered email or mobile number
                  </label>
                  <input
                    id="reset-identifier"
                    type="text"
                    required
                    value={identifier}
                    onChange={(e) => setIdentifier(e.target.value)}
                    placeholder="you@example.com or +919876543210"
                    className={INPUT_CLASS}
                  />
                </div>
                <div>
                  <label htmlFor="reset-otp" className={LABEL_CLASS}>
                    6-digit OTP code
                  </label>
                  <input
                    id="reset-otp"
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    required
                    value={otp}
                    onChange={(e) => setOtp(e.target.value.replace(/\D/g, "").slice(0, 6))}
                    placeholder="000000"
                    className={`${INPUT_CLASS} text-center font-mono text-lg tracking-[0.4em] tabular-nums`}
                  />
                </div>
                <div>
                  <label htmlFor="reset-password" className={LABEL_CLASS}>
                    New password
                  </label>
                  <input
                    id="reset-password"
                    type="password"
                    autoComplete="new-password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Create a strong password"
                    className={INPUT_CLASS}
                  />
                  <PasswordChecks password={password} />
                </div>
                <div>
                  <label htmlFor="reset-confirm" className={LABEL_CLASS}>
                    Confirm new password
                  </label>
                  <input
                    id="reset-confirm"
                    type="password"
                    autoComplete="new-password"
                    required
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Re-enter new password"
                    className={INPUT_CLASS}
                  />
                </div>
                <button
                  type="submit"
                  disabled={busy || otp.length !== 6}
                  className="inline-flex h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-md bg-lapis text-sm font-medium text-white transition-colors hover:bg-lapis-hover disabled:opacity-65"
                >
                  {busy && <Loader2 className="h-4 w-4 animate-spin" />}
                  Reset Password
                </button>
              </form>
              <div className="mt-5 flex items-center justify-between text-xs text-ink-muted">
                <button
                  type="button"
                  disabled={busy || resendCooldown > 0}
                  onClick={() => void handleResend("password_reset")}
                  className="cursor-pointer font-medium text-cyan-accent hover:text-ink disabled:text-ink-subtle"
                >
                  {resendCooldown > 0 ? `Resend OTP in ${resendCooldown}s` : "Resend reset OTP"}
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate("/login")}
                  className="cursor-pointer hover:text-ink"
                >
                  Back to Sign In
                </button>
              </div>
            </div>
          )}

          {/* ONE-TIME FIRST-RUN ADMIN SETUP */}
          {mode === "admin-setup" && (
            <div>
              <h1 className="font-serif text-2xl font-semibold text-ink">
                First-Run Administrator Setup
              </h1>
              <p className="mt-1.5 text-sm text-ink-muted">
                Claim the initial administrator account with mandatory TOTP MFA. This route locks
                permanently as soon as the first admin is activated.
              </p>

              {!showAdminSetupLink ? (
                <div className="mt-6 rounded-md border border-rule bg-paper p-4 text-sm text-ink-muted">
                  An administrator account already exists. Use the server CLI (
                  <code className="font-mono text-xs text-ink">npm run admin:create</code>) to
                  provision additional administrators.
                </div>
              ) : (
                <form onSubmit={handleCompleteAdmin} className="mt-5 space-y-4">
                  {authStatus?.bootstrapTokenRequired && (
                    <div>
                      <label htmlFor="adm-token" className={LABEL_CLASS}>
                        Bootstrap token
                      </label>
                      <input
                        id="adm-token"
                        type="password"
                        required
                        value={bootstrapToken}
                        onChange={(e) => setBootstrapToken(e.target.value)}
                        placeholder="ADMIN_BOOTSTRAP_TOKEN value"
                        className={INPUT_CLASS}
                      />
                    </div>
                  )}
                  <div>
                    <label htmlFor="adm-name" className={LABEL_CLASS}>
                      Administrator full name
                    </label>
                    <input
                      id="adm-name"
                      type="text"
                      required
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder="Managing Editor"
                      className={INPUT_CLASS}
                    />
                  </div>
                  <div>
                    <label htmlFor="adm-id" className={LABEL_CLASS}>
                      Administrator email or mobile
                    </label>
                    <input
                      id="adm-id"
                      type="text"
                      required
                      value={identifier}
                      onChange={(e) => setIdentifier(e.target.value)}
                      placeholder="admin@polymathisian.com"
                      className={INPUT_CLASS}
                    />
                  </div>
                  <div>
                    <label htmlFor="adm-pw" className={LABEL_CLASS}>
                      Password
                    </label>
                    <input
                      id="adm-pw"
                      type="password"
                      autoComplete="new-password"
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Create a strong password"
                      className={INPUT_CLASS}
                    />
                    <PasswordChecks password={password} />
                  </div>
                  <div>
                    <label htmlFor="adm-confirm" className={LABEL_CLASS}>
                      Confirm password
                    </label>
                    <input
                      id="adm-confirm"
                      type="password"
                      autoComplete="new-password"
                      required
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="Re-enter password"
                      className={INPUT_CLASS}
                    />
                  </div>

                  {!bootstrapSecret ? (
                    <button
                      type="button"
                      disabled={busy || !identifier.trim()}
                      onClick={() => void handlePrepareAdmin()}
                      className="inline-flex h-10 w-full cursor-pointer items-center justify-center gap-2 rounded-md border border-cyan-accent/50 bg-paper text-xs font-medium text-cyan-accent transition-colors hover:bg-lapis-soft disabled:opacity-60"
                    >
                      {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                      Generate MFA Secret
                    </button>
                  ) : (
                    <div className="space-y-3 rounded-md border border-rule-strong bg-paper p-4">
                      <p className="text-xs font-medium text-ink">
                        Add this secret key to Google Authenticator, Authy, or 1Password:
                      </p>
                      <p className="break-all rounded border border-rule bg-surface px-3 py-2 font-mono text-xs text-cyan-accent">
                        {bootstrapSecret}
                      </p>
                      {bootstrapUri && (
                        <p className="break-all font-mono text-[10px] text-ink-subtle">
                          {bootstrapUri}
                        </p>
                      )}
                      <div>
                        <label htmlFor="adm-totp" className={LABEL_CLASS}>
                          Live 6-digit authenticator code
                        </label>
                        <input
                          id="adm-totp"
                          type="text"
                          inputMode="numeric"
                          maxLength={6}
                          required
                          value={mfaCode}
                          onChange={(e) => setMfaCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                          placeholder="000000"
                          className={`${INPUT_CLASS} text-center font-mono text-lg tracking-[0.4em] tabular-nums`}
                        />
                      </div>
                      <button
                        type="submit"
                        disabled={busy || mfaCode.length !== 6}
                        className="inline-flex h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-md bg-lapis text-sm font-medium text-white transition-colors hover:bg-lapis-hover disabled:opacity-65"
                      >
                        {busy && <Loader2 className="h-4 w-4 animate-spin" />}
                        Activate Administrator Account
                      </button>
                    </div>
                  )}
                </form>
              )}

              <div className="mt-5 border-t border-rule pt-4 text-xs text-ink-muted">
                <button
                  type="button"
                  onClick={() => onNavigate("/login")}
                  className="cursor-pointer hover:text-ink"
                >
                  Back to Sign In
                </button>
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
