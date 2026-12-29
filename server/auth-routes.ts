import type { Express, Request, Response } from "express";
import {
  buildTotpUri,
  decryptSecret,
  encryptSecret,
  generateNumericOtp,
  generateTotpSecret,
  hashPassword,
  maskIdentifier,
  normalizeIdentifier,
  safeEqualHex,
  sha256Hex,
  validatePasswordStrength,
  verifyPassword,
  verifyTotpCode,
} from "./auth-crypto.ts";
import {
  clearAuthCookie,
  createRateLimiter,
  getClientIp,
  MFA_COOKIE_NAME,
  parseCookies,
  requireAdmin,
  requireAuth,
  SESSION_COOKIE_NAME,
  setAuthCookie,
} from "./auth-middleware.ts";
import {
  authStore,
  MFA_PENDING_TTL_MS,
  OTP_TTL_MS,
  toPublicUser,
  type AccountStatus,
} from "./auth-store.ts";
import { dispatchOtp, getOtpChannelAvailability } from "./otp-providers.ts";
import { store } from "./store.ts";

// Pending bootstrap TOTP secrets stored strictly in memory while first-run setup is open.
const bootstrapTotpCache = new Map<string, { secret: string; expiresAt: number }>();

const loginLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  maxRequests: 15,
  message: "Too many sign-in attempts. Please wait 15 minutes before trying again.",
});

const otpRequestLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  maxRequests: 6,
  message: "Too many OTP requests. Please wait before requesting another code.",
});

const otpVerifyLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  maxRequests: 15,
  message: "Too many verification attempts. Please try again later.",
});

function hasBootstrapTokenConfigured(): boolean {
  return Boolean(process.env.ADMIN_BOOTSTRAP_TOKEN?.trim());
}

export function registerAuthRoutes(app: Express): void {
  // ── Session & Configuration Status ─────────────────────────────────────────

  app.get("/api/auth/status", (req: Request, res: Response) => {
    const channels = getOtpChannelAvailability();
    res.json({
      authenticated: Boolean(req.auth),
      user: req.auth?.user ?? null,
      adminExists: authStore.hasAnyAdmin(),
      bootstrapTokenRequired: hasBootstrapTokenConfigured(),
      otpChannels: channels,
    });
  });

  app.get("/api/auth/me", requireAuth, (req: Request, res: Response) => {
    res.json({ user: req.auth!.user, expiresAt: req.auth!.expiresAt });
  });

  app.patch("/api/auth/account", requireAuth, (req: Request, res: Response) => {
    const body = req.body as { fullName?: unknown };
    const fullName = typeof body?.fullName === "string" ? body.fullName.trim() : "";
    if (fullName.length < 2 || fullName.length > 100) {
      res.status(400).json({ error: "Full name must be between 2 and 100 characters." });
      return;
    }
    const updated = authStore.updateUserProfile(req.auth!.userId, fullName);
    if (!updated) {
      res.status(404).json({ error: "Account not found." });
      return;
    }
    authStore.appendAuditLog({
      userId: req.auth!.userId,
      eventType: "profile_updated",
      actorRole: req.auth!.role,
      ipAddress: getClientIp(req),
      userAgent: req.headers["user-agent"] ?? null,
      outcome: "ok",
    });
    res.json({ user: updated });
  });

  app.post("/api/auth/change-password", requireAuth, loginLimiter, async (req: Request, res: Response) => {
    const body = req.body as { currentPassword?: unknown; newPassword?: unknown };
    const currentPassword = typeof body?.currentPassword === "string" ? body.currentPassword : "";
    const newPassword = typeof body?.newPassword === "string" ? body.newPassword : "";

    const strengthError = validatePasswordStrength(newPassword);
    if (strengthError) {
      res.status(400).json({ error: strengthError });
      return;
    }

    const user = authStore.findUserById(req.auth!.userId);
    if (!user) {
      res.status(404).json({ error: "Account not found." });
      return;
    }

    const ok = await verifyPassword(user.passwordHash, currentPassword);
    if (!ok) {
      authStore.appendAuditLog({
        userId: user.id,
        eventType: "password_change_failed",
        actorRole: user.role,
        ipAddress: getClientIp(req),
        userAgent: req.headers["user-agent"] ?? null,
        outcome: "denied",
        detail: "Incorrect current password",
      });
      res.status(401).json({ error: "Current password is incorrect." });
      return;
    }

    const reused = await verifyPassword(user.passwordHash, newPassword);
    if (reused) {
      res.status(400).json({ error: "Choose a new password different from your current password." });
      return;
    }

    const newHash = await hashPassword(newPassword);
    authStore.updateUserPasswordAndRevokeSessions(user.id, newHash);
    const updatedUser = authStore.findUserById(user.id)!;

    // Issue a fresh session for the current device after revoking older sessions.
    const session = authStore.createSession({
      user: updatedUser,
      mfaVerified: req.auth!.mfaVerified,
      ipAddress: getClientIp(req),
      userAgent: req.headers["user-agent"] ?? null,
    });
    setAuthCookie(req, res, SESSION_COOKIE_NAME, session.rawToken, session.ttlMs);

    authStore.appendAuditLog({
      userId: user.id,
      eventType: user.mustChangePassword ? "temporary_password_changed" : "password_changed",
      actorRole: user.role,
      ipAddress: getClientIp(req),
      userAgent: req.headers["user-agent"] ?? null,
      outcome: "ok",
    });

    res.json({
      ok: true,
      user: toPublicUser(updatedUser),
      message: user.mustChangePassword
        ? "Password updated. Your administrator workspace is now unlocked."
        : "Password updated and other active sessions signed out.",
    });
  });

  // ── Viewer Registration & OTP Verification ─────────────────────────────────

  app.post("/api/auth/register", otpRequestLimiter, async (req: Request, res: Response) => {
    const body = req.body as {
      fullName?: unknown;
      identifier?: unknown;
      password?: unknown;
      confirmPassword?: unknown;
    };

    const fullName = typeof body?.fullName === "string" ? body.fullName.trim() : "";
    const rawIdentifier = typeof body?.identifier === "string" ? body.identifier : "";
    const password = typeof body?.password === "string" ? body.password : "";
    const confirmPassword = typeof body?.confirmPassword === "string" ? body.confirmPassword : "";

    if (fullName.length < 2 || fullName.length > 100) {
      res.status(400).json({ error: "Please enter your full name (2–100 characters)." });
      return;
    }
    const normalized = normalizeIdentifier(rawIdentifier);
    if (!normalized) {
      res.status(400).json({
        error: "Enter a valid email address or mobile number (e.g., +919876543210).",
      });
      return;
    }
    const strengthError = validatePasswordStrength(password);
    if (strengthError) {
      res.status(400).json({ error: strengthError });
      return;
    }
    if (password !== confirmPassword) {
      res.status(400).json({ error: "Passwords do not match." });
      return;
    }

    // Fail honestly if the requested OTP channel provider is not configured.
    const availability = getOtpChannelAvailability();
    if (normalized.channel === "email" && !availability.emailConfigured) {
      res.status(503).json({
        error:
          "Email OTP verification is currently unavailable because no email provider is configured on this server.",
      });
      return;
    }
    if (normalized.channel === "whatsapp" && !availability.whatsappConfigured) {
      res.status(503).json({
        error:
          "WhatsApp OTP delivery requires an approved WhatsApp Business integration and is not configured on this server.",
      });
      return;
    }

    const hint = maskIdentifier(normalized.channel, normalized.value);
    const existing = authStore.findUserByEmailOrMobile(normalized.channel, normalized.value);

    // Prevent account enumeration for already active accounts.
    if (existing && existing.accountStatus !== "pending_verification") {
      authStore.appendAuditLog({
        userId: existing.id,
        eventType: "register_existing",
        actorRole: existing.role,
        identifierHint: hint,
        ipAddress: getClientIp(req),
        userAgent: req.headers["user-agent"] ?? null,
        outcome: "denied",
      });
      res.status(200).json({
        ok: true,
        channel: normalized.channel,
        destinationHint: hint,
        message:
          "If this contact is eligible for a new account, a verification code has been sent.",
      });
      return;
    }

    const passwordHash = await hashPassword(password);
    const user = existing
      ? authStore.updatePendingViewerCredentials({
          userId: existing.id,
          fullName,
          passwordHash,
        })
      : authStore.createViewerAccount({
          fullName,
          email: normalized.channel === "email" ? normalized.value : null,
          mobile: normalized.channel === "whatsapp" ? normalized.value : null,
          passwordHash,
        });

    const otp = generateNumericOtp(6);
    const { expiresAt } = authStore.createOtpChallenge({
      userId: user.id,
      channel: normalized.channel,
      destination: normalized.value,
      purpose: "signup_verify",
      code: otp,
      ttlMs: OTP_TTL_MS,
    });

    const delivery = await dispatchOtp({
      channel: normalized.channel,
      destination: normalized.value,
      otp,
      purpose: "signup_verify",
      expiresMinutes: Math.round(OTP_TTL_MS / 60000),
    });

    if (!delivery.delivered) {
      authStore.appendAuditLog({
        userId: user.id,
        eventType: "otp_delivery_failed",
        actorRole: "VIEWER",
        identifierHint: hint,
        ipAddress: getClientIp(req),
        userAgent: req.headers["user-agent"] ?? null,
        outcome: "error",
        detail: `${normalized.channel}:${delivery.errorCode ?? "failed"}`,
      });
      res.status(503).json({
        error: delivery.message ?? "Unable to deliver verification code right now.",
      });
      return;
    }

    authStore.appendAuditLog({
      userId: user.id,
      eventType: "register_otp_sent",
      actorRole: "VIEWER",
      identifierHint: hint,
      ipAddress: getClientIp(req),
      userAgent: req.headers["user-agent"] ?? null,
      outcome: "ok",
      detail: `channel=${normalized.channel}`,
    });

    res.status(201).json({
      ok: true,
      channel: normalized.channel,
      destinationHint: hint,
      expiresAt,
      message:
        normalized.channel === "email"
          ? `A 6-digit verification code was sent to ${hint}.`
          : `A 6-digit verification code was sent via WhatsApp to ${hint}.`,
    });
  });

  app.post("/api/auth/verify-otp", otpVerifyLimiter, (req: Request, res: Response) => {
    const body = req.body as { identifier?: unknown; otp?: unknown };
    const rawIdentifier = typeof body?.identifier === "string" ? body.identifier : "";
    const otp = typeof body?.otp === "string" ? body.otp.replace(/\s+/g, "") : "";

    const normalized = normalizeIdentifier(rawIdentifier);
    if (!normalized || !/^\d{6}$/.test(otp)) {
      res.status(400).json({ error: "Provide your registered contact and the 6-digit code." });
      return;
    }

    const hint = maskIdentifier(normalized.channel, normalized.value);
    const verified = authStore.verifyAndConsumeOtp({
      destination: normalized.value,
      purpose: "signup_verify",
      code: otp,
    });

    if (!verified.ok) {
      authStore.appendAuditLog({
        eventType: "otp_verify_failed",
        identifierHint: hint,
        ipAddress: getClientIp(req),
        userAgent: req.headers["user-agent"] ?? null,
        outcome: "denied",
        detail: verified.reason,
      });
      res.status(400).json({ error: verified.reason });
      return;
    }

    const activated = authStore.activateVerifiedUser(verified.userId, verified.channel);
    if (!activated) {
      res.status(400).json({ error: "Account could not be activated." });
      return;
    }

    authStore.appendAuditLog({
      userId: activated.id,
      eventType: "account_verified",
      actorRole: activated.role,
      identifierHint: hint,
      ipAddress: getClientIp(req),
      userAgent: req.headers["user-agent"] ?? null,
      outcome: "ok",
    });

    res.json({
      ok: true,
      user: activated,
      message: "Your Viewer account is verified and active. Please sign in.",
    });
  });

  app.post("/api/auth/resend-otp", otpRequestLimiter, async (req: Request, res: Response) => {
    const body = req.body as { identifier?: unknown; purpose?: unknown };
    const rawIdentifier = typeof body?.identifier === "string" ? body.identifier : "";
    const purpose = body?.purpose === "password_reset" ? "password_reset" : "signup_verify";
    const normalized = normalizeIdentifier(rawIdentifier);
    if (!normalized) {
      res.status(400).json({ error: "Enter a valid email address or mobile number." });
      return;
    }

    const availability = getOtpChannelAvailability();
    if (normalized.channel === "email" && !availability.emailConfigured) {
      res.status(503).json({ error: "Email OTP delivery is not configured on this server." });
      return;
    }
    if (normalized.channel === "whatsapp" && !availability.whatsappConfigured) {
      res.status(503).json({
        error: "WhatsApp OTP delivery requires an approved WhatsApp Business integration.",
      });
      return;
    }

    const hint = maskIdentifier(normalized.channel, normalized.value);
    const user = authStore.findUserByEmailOrMobile(normalized.channel, normalized.value);

    // Always respond generically to prevent account enumeration.
    if (
      !user ||
      (purpose === "signup_verify" && user.accountStatus !== "pending_verification") ||
      (purpose === "password_reset" && user.accountStatus !== "active")
    ) {
      res.json({
        ok: true,
        destinationHint: hint,
        message: "If an eligible account matches that contact, a new code has been sent.",
      });
      return;
    }

    const otp = generateNumericOtp(6);
    const { challengeId, expiresAt } = authStore.createOtpChallenge({
      userId: user.id,
      channel: normalized.channel,
      destination: normalized.value,
      purpose,
      code: otp,
      ttlMs: OTP_TTL_MS,
    });
    if (purpose === "password_reset") {
      authStore.createPasswordResetRequest({
        userId: user.id,
        channel: normalized.channel,
        destination: normalized.value,
        challengeId,
      });
    }

    const delivery = await dispatchOtp({
      channel: normalized.channel,
      destination: normalized.value,
      otp,
      purpose,
      expiresMinutes: Math.round(OTP_TTL_MS / 60000),
    });
    if (!delivery.delivered) {
      res.status(503).json({
        error: delivery.message ?? "Unable to deliver OTP right now.",
      });
      return;
    }

    res.json({
      ok: true,
      destinationHint: hint,
      expiresAt,
      message: "If an eligible account matches that contact, a new code has been sent.",
    });
  });

  // ── Sign In & Admin MFA ────────────────────────────────────────────────────

  app.post("/api/auth/login", loginLimiter, async (req: Request, res: Response) => {
    const body = req.body as { identifier?: unknown; password?: unknown };
    const rawIdentifier = typeof body?.identifier === "string" ? body.identifier : "";
    const password = typeof body?.password === "string" ? body.password : "";

    const normalized = normalizeIdentifier(rawIdentifier);
    if (!normalized || !password) {
      res.status(400).json({ error: "Enter your email or mobile number and password." });
      return;
    }

    const hint = maskIdentifier(normalized.channel, normalized.value);
    const user = authStore.findUserByEmailOrMobile(normalized.channel, normalized.value);
    if (!user) {
      authStore.appendAuditLog({
        eventType: "login_failed",
        identifierHint: hint,
        ipAddress: getClientIp(req),
        userAgent: req.headers["user-agent"] ?? null,
        outcome: "denied",
        detail: "unknown_identifier",
      });
      res.status(401).json({ error: "Invalid credentials." });
      return;
    }

    if (user.lockedUntil && user.lockedUntil > new Date().toISOString()) {
      authStore.appendAuditLog({
        userId: user.id,
        eventType: "login_locked",
        actorRole: user.role,
        identifierHint: hint,
        ipAddress: getClientIp(req),
        userAgent: req.headers["user-agent"] ?? null,
        outcome: "denied",
      });
      res.status(429).json({
        error: "Account temporarily locked due to repeated failed attempts. Try again later.",
      });
      return;
    }

    const passwordValid = await verifyPassword(user.passwordHash, password);
    if (!passwordValid) {
      authStore.recordFailedLogin(user);
      authStore.appendAuditLog({
        userId: user.id,
        eventType: "login_failed",
        actorRole: user.role,
        identifierHint: hint,
        ipAddress: getClientIp(req),
        userAgent: req.headers["user-agent"] ?? null,
        outcome: "denied",
        detail: "bad_password",
      });
      res.status(401).json({ error: "Invalid credentials." });
      return;
    }

    if (user.accountStatus === "pending_verification") {
      res.status(403).json({
        error: "Please verify your account with the OTP code sent to your email or WhatsApp.",
        code: "VERIFICATION_REQUIRED",
        channel: normalized.channel,
      });
      return;
    }

    if (user.accountStatus === "suspended") {
      res.status(403).json({ error: "This account has been suspended. Contact an administrator." });
      return;
    }

    // Administrator accounts strictly require MFA (TOTP) before receiving a full session.
    if (user.role === "ADMIN") {
      if (!user.mfaEnabled || !user.mfaSecretEnc) {
        res.status(403).json({
          error:
            "Administrator MFA is not configured for this account. Re-provision using scripts/create_admin.ts.",
        });
        return;
      }
      const { rawToken, expiresAt } = authStore.createAdminMfaPendingToken(user.id);
      setAuthCookie(req, res, MFA_COOKIE_NAME, rawToken, MFA_PENDING_TTL_MS);
      authStore.appendAuditLog({
        userId: user.id,
        eventType: "admin_mfa_challenge_issued",
        actorRole: "ADMIN",
        identifierHint: hint,
        ipAddress: getClientIp(req),
        userAgent: req.headers["user-agent"] ?? null,
        outcome: "ok",
      });
      res.json({
        mfaRequired: true,
        expiresAt,
        message: "Enter the 6-digit code from your authenticator app to complete sign-in.",
      });
      return;
    }

    authStore.recordSuccessfulLogin(user.id);
    const session = authStore.createSession({
      user,
      mfaVerified: true,
      ipAddress: getClientIp(req),
      userAgent: req.headers["user-agent"] ?? null,
    });
    setAuthCookie(req, res, SESSION_COOKIE_NAME, session.rawToken, session.ttlMs);

    authStore.appendAuditLog({
      userId: user.id,
      eventType: "login_success",
      actorRole: user.role,
      identifierHint: hint,
      ipAddress: getClientIp(req),
      userAgent: req.headers["user-agent"] ?? null,
      outcome: "ok",
    });

    res.json({
      mfaRequired: false,
      user: toPublicUser(user),
      expiresAt: session.expiresAt,
    });
  });

  app.post("/api/auth/mfa/verify", otpVerifyLimiter, (req: Request, res: Response) => {
    const cookies = parseCookies(req.headers.cookie);
    const pendingToken = cookies[MFA_COOKIE_NAME];
    const body = req.body as { code?: unknown };
    const code = typeof body?.code === "string" ? body.code.replace(/\s+/g, "") : "";

    if (!pendingToken) {
      res.status(401).json({ error: "MFA challenge expired. Please sign in again." });
      return;
    }
    if (!/^\d{6}$/.test(code)) {
      res.status(400).json({ error: "Enter the 6-digit code from your authenticator app." });
      return;
    }

    const user = authStore.consumePendingMfaChallenge(pendingToken);
    if (!user || user.role !== "ADMIN" || !user.mfaSecretEnc) {
      clearAuthCookie(req, res, MFA_COOKIE_NAME);
      res.status(401).json({ error: "MFA challenge expired. Please sign in again." });
      return;
    }

    const secret = decryptSecret(user.mfaSecretEnc);
    if (!secret) {
      res.status(500).json({
        error:
          "Unable to decrypt MFA secret. Ensure AUTH_ENCRYPTION_KEY is set consistently on the server.",
      });
      return;
    }

    if (!verifyTotpCode(secret, code)) {
      const { exhausted } = authStore.registerFailedMfaAttempt(pendingToken);
      authStore.appendAuditLog({
        userId: user.id,
        eventType: "admin_mfa_failed",
        actorRole: "ADMIN",
        ipAddress: getClientIp(req),
        userAgent: req.headers["user-agent"] ?? null,
        outcome: "denied",
      });
      if (exhausted) {
        clearAuthCookie(req, res, MFA_COOKIE_NAME);
        res.status(401).json({ error: "Too many failed MFA attempts. Please sign in again." });
        return;
      }
      res.status(401).json({ error: "Invalid authenticator code." });
      return;
    }

    authStore.markAdminMfaConsumed(pendingToken);
    clearAuthCookie(req, res, MFA_COOKIE_NAME);
    authStore.recordSuccessfulLogin(user.id);

    const session = authStore.createSession({
      user,
      mfaVerified: true,
      ipAddress: getClientIp(req),
      userAgent: req.headers["user-agent"] ?? null,
    });
    setAuthCookie(req, res, SESSION_COOKIE_NAME, session.rawToken, session.ttlMs);

    authStore.appendAuditLog({
      userId: user.id,
      eventType: "admin_login_success",
      actorRole: "ADMIN",
      ipAddress: getClientIp(req),
      userAgent: req.headers["user-agent"] ?? null,
      outcome: "ok",
    });

    res.json({
      user: toPublicUser(user),
      mustChangePassword: user.mustChangePassword,
      expiresAt: session.expiresAt,
    });
  });

  app.post("/api/auth/logout", (req: Request, res: Response) => {
    const cookies = parseCookies(req.headers.cookie);
    const token = cookies[SESSION_COOKIE_NAME];
    if (token) {
      authStore.revokeSessionByToken(token);
    }
    clearAuthCookie(req, res, SESSION_COOKIE_NAME);
    clearAuthCookie(req, res, MFA_COOKIE_NAME);
    if (req.auth) {
      authStore.appendAuditLog({
        userId: req.auth.userId,
        eventType: "logout",
        actorRole: req.auth.role,
        ipAddress: getClientIp(req),
        userAgent: req.headers["user-agent"] ?? null,
        outcome: "ok",
      });
    }
    res.json({ ok: true });
  });

  // ── Password Reset Flow ────────────────────────────────────────────────────

  app.post("/api/auth/forgot-password", otpRequestLimiter, async (req: Request, res: Response) => {
    const body = req.body as { identifier?: unknown };
    const rawIdentifier = typeof body?.identifier === "string" ? body.identifier : "";
    const normalized = normalizeIdentifier(rawIdentifier);
    if (!normalized) {
      res.status(400).json({ error: "Enter a valid email address or mobile number." });
      return;
    }

    const availability = getOtpChannelAvailability();
    if (normalized.channel === "email" && !availability.emailConfigured) {
      res.status(503).json({
        error:
          "Email OTP delivery is not configured on this server. Password reset codes cannot be sent right now.",
      });
      return;
    }
    if (normalized.channel === "whatsapp" && !availability.whatsappConfigured) {
      res.status(503).json({
        error:
          "WhatsApp OTP delivery requires an approved WhatsApp Business integration and is not configured.",
      });
      return;
    }

    const hint = maskIdentifier(normalized.channel, normalized.value);
    const user = authStore.findUserByEmailOrMobile(normalized.channel, normalized.value);

    // Generic response prevents account enumeration.
    if (!user || user.accountStatus !== "active") {
      authStore.appendAuditLog({
        eventType: "password_reset_requested",
        identifierHint: hint,
        ipAddress: getClientIp(req),
        userAgent: req.headers["user-agent"] ?? null,
        outcome: "ok",
        detail: "no_eligible_account",
      });
      res.json({
        ok: true,
        channel: normalized.channel,
        destinationHint: hint,
        message: "If an active account matches that contact, a reset OTP has been sent.",
      });
      return;
    }

    const otp = generateNumericOtp(6);
    const { challengeId, expiresAt } = authStore.createOtpChallenge({
      userId: user.id,
      channel: normalized.channel,
      destination: normalized.value,
      purpose: "password_reset",
      code: otp,
      ttlMs: OTP_TTL_MS,
    });
    authStore.createPasswordResetRequest({
      userId: user.id,
      channel: normalized.channel,
      destination: normalized.value,
      challengeId,
    });

    const delivery = await dispatchOtp({
      channel: normalized.channel,
      destination: normalized.value,
      otp,
      purpose: "password_reset",
      expiresMinutes: Math.round(OTP_TTL_MS / 60000),
    });
    if (!delivery.delivered) {
      res.status(503).json({
        error: delivery.message ?? "Unable to deliver password reset OTP right now.",
      });
      return;
    }

    authStore.appendAuditLog({
      userId: user.id,
      eventType: "password_reset_otp_sent",
      actorRole: user.role,
      identifierHint: hint,
      ipAddress: getClientIp(req),
      userAgent: req.headers["user-agent"] ?? null,
      outcome: "ok",
      detail: `channel=${normalized.channel}`,
    });

    res.json({
      ok: true,
      channel: normalized.channel,
      destinationHint: hint,
      expiresAt,
      message: "If an active account matches that contact, a reset OTP has been sent.",
    });
  });

  app.post("/api/auth/reset-password", otpVerifyLimiter, async (req: Request, res: Response) => {
    const body = req.body as {
      identifier?: unknown;
      otp?: unknown;
      newPassword?: unknown;
      confirmPassword?: unknown;
    };

    const rawIdentifier = typeof body?.identifier === "string" ? body.identifier : "";
    const otp = typeof body?.otp === "string" ? body.otp.replace(/\s+/g, "") : "";
    const newPassword = typeof body?.newPassword === "string" ? body.newPassword : "";
    const confirmPassword = typeof body?.confirmPassword === "string" ? body.confirmPassword : "";

    const normalized = normalizeIdentifier(rawIdentifier);
    if (!normalized || !/^\d{6}$/.test(otp)) {
      res.status(400).json({ error: "Enter your registered contact and the 6-digit OTP code." });
      return;
    }
    const strengthError = validatePasswordStrength(newPassword);
    if (strengthError) {
      res.status(400).json({ error: strengthError });
      return;
    }
    if (newPassword !== confirmPassword) {
      res.status(400).json({ error: "Passwords do not match." });
      return;
    }

    const newHash = await hashPassword(newPassword);
    const result = authStore.completePasswordResetTransactional({
      destination: normalized.value,
      code: otp,
      newPasswordHash: newHash,
    });

    const hint = maskIdentifier(normalized.channel, normalized.value);
    if (!result.ok) {
      authStore.appendAuditLog({
        eventType: "password_reset_failed",
        identifierHint: hint,
        ipAddress: getClientIp(req),
        userAgent: req.headers["user-agent"] ?? null,
        outcome: "denied",
        detail: result.reason,
      });
      res.status(400).json({ error: result.reason });
      return;
    }

    authStore.appendAuditLog({
      userId: result.userId,
      eventType: "password_reset_completed",
      identifierHint: hint,
      ipAddress: getClientIp(req),
      userAgent: req.headers["user-agent"] ?? null,
      outcome: "ok",
    });

    res.json({
      ok: true,
      message: "Password updated and previous sessions revoked. Please sign in with your new password.",
    });
  });

  // ── One-Time First-Run Admin Provisioning (Locks Permanently Once Claimed) ─

  app.post("/api/auth/bootstrap-admin/prepare", loginLimiter, (req: Request, res: Response) => {
    if (authStore.hasAnyAdmin()) {
      res.status(403).json({
        error: "An administrator account already exists. Use scripts/create_admin.ts for additional admins.",
      });
      return;
    }
    const body = req.body as { identifier?: unknown; bootstrapToken?: unknown };
    if (hasBootstrapTokenConfigured()) {
      const provided = typeof body?.bootstrapToken === "string" ? body.bootstrapToken.trim() : "";
      const expected = process.env.ADMIN_BOOTSTRAP_TOKEN!.trim();
      if (!provided || !safeEqualHex(sha256Hex(provided), sha256Hex(expected))) {
        res.status(403).json({ error: "Invalid administrator bootstrap token." });
        return;
      }
    }
    const normalized = normalizeIdentifier(typeof body?.identifier === "string" ? body.identifier : "");
    if (!normalized) {
      res.status(400).json({ error: "Enter a valid administrator email address or mobile number." });
      return;
    }

    const secret = generateTotpSecret(20);
    bootstrapTotpCache.set(normalized.value, { secret, expiresAt: Date.now() + 10 * 60 * 1000 });
    res.json({
      secret,
      otpAuthUri: buildTotpUri(secret, normalized.value, "POLYMATHISIAN"),
    });
  });

  app.post("/api/auth/bootstrap-admin", loginLimiter, async (req: Request, res: Response) => {
    if (authStore.hasAnyAdmin()) {
      res.status(403).json({
        error: "Administrator setup is locked because an admin account already exists.",
      });
      return;
    }
    const body = req.body as {
      fullName?: unknown;
      identifier?: unknown;
      password?: unknown;
      confirmPassword?: unknown;
      totpCode?: unknown;
      bootstrapToken?: unknown;
    };

    if (hasBootstrapTokenConfigured()) {
      const provided = typeof body?.bootstrapToken === "string" ? body.bootstrapToken.trim() : "";
      const expected = process.env.ADMIN_BOOTSTRAP_TOKEN!.trim();
      if (!provided || !safeEqualHex(sha256Hex(provided), sha256Hex(expected))) {
        res.status(403).json({ error: "Invalid administrator bootstrap token." });
        return;
      }
    }

    const fullName = typeof body?.fullName === "string" ? body.fullName.trim() : "";
    const normalized = normalizeIdentifier(typeof body?.identifier === "string" ? body.identifier : "");
    const password = typeof body?.password === "string" ? body.password : "";
    const confirmPassword = typeof body?.confirmPassword === "string" ? body.confirmPassword : "";
    const totpCode = typeof body?.totpCode === "string" ? body.totpCode.replace(/\s+/g, "") : "";

    if (fullName.length < 2 || fullName.length > 100) {
      res.status(400).json({ error: "Enter administrator full name (2–100 characters)." });
      return;
    }
    if (!normalized) {
      res.status(400).json({ error: "Enter a valid email address or mobile number." });
      return;
    }
    const strengthError = validatePasswordStrength(password);
    if (strengthError) {
      res.status(400).json({ error: strengthError });
      return;
    }
    if (password !== confirmPassword) {
      res.status(400).json({ error: "Passwords do not match." });
      return;
    }

    const pending = bootstrapTotpCache.get(normalized.value);
    if (!pending || pending.expiresAt < Date.now()) {
      res.status(400).json({ error: "MFA setup session expired. Click Generate MFA Secret again." });
      return;
    }
    if (!verifyTotpCode(pending.secret, totpCode)) {
      res.status(400).json({ error: "Invalid 6-digit authenticator code. Check your app and retry." });
      return;
    }

    try {
      const passwordHash = await hashPassword(password);
      const admin = authStore.provisionAdminAtomic({
        fullName,
        email: normalized.channel === "email" ? normalized.value : null,
        mobile: normalized.channel === "whatsapp" ? normalized.value : null,
        passwordHash,
        mfaSecretEnc: encryptSecret(pending.secret),
        allowWhenAdminExists: false,
      });
      bootstrapTotpCache.delete(normalized.value);

      const session = authStore.createSession({
        user: admin,
        mfaVerified: true,
        ipAddress: getClientIp(req),
        userAgent: req.headers["user-agent"] ?? null,
      });
      setAuthCookie(req, res, SESSION_COOKIE_NAME, session.rawToken, session.ttlMs);

      authStore.appendAuditLog({
        userId: admin.id,
        eventType: "admin_bootstrapped",
        actorRole: "ADMIN",
        identifierHint: maskIdentifier(normalized.channel, normalized.value),
        ipAddress: getClientIp(req),
        userAgent: req.headers["user-agent"] ?? null,
        outcome: "ok",
      });

      res.status(201).json({ user: toPublicUser(admin), expiresAt: session.expiresAt });
    } catch (err) {
      if (err instanceof Error && err.message === "ADMIN_ALREADY_EXISTS") {
        res.status(403).json({ error: "Administrator setup is already locked." });
        return;
      }
      res.status(500).json({ error: "Could not complete administrator setup." });
    }
  });

  // ── Admin-Only Overview, User Management & Audit Logs ──────────────────────

  app.get("/api/admin/overview", requireAdmin, (_req: Request, res: Response) => {
    res.json({
      newsroom: store.getStats(),
      users: authStore.getUserStats(),
      recentAudit: authStore.listAuditLogs(12),
    });
  });

  app.get("/api/admin/users", requireAdmin, (_req: Request, res: Response) => {
    res.json({
      users: authStore.listUsers(200),
      stats: authStore.getUserStats(),
    });
  });

  app.patch("/api/admin/users/:id", requireAdmin, (req: Request, res: Response) => {
    const targetId = req.params.id;
    const body = req.body as { accountStatus?: unknown };
    const status = body?.accountStatus;
    if (status !== "active" && status !== "suspended") {
      res.status(400).json({ error: "accountStatus must be 'active' or 'suspended'." });
      return;
    }
    if (targetId === req.auth!.userId && status === "suspended") {
      res.status(400).json({ error: "You cannot suspend your own administrator account." });
      return;
    }
    const target = authStore.findUserById(targetId);
    if (!target) {
      res.status(404).json({ error: "User not found." });
      return;
    }
    const updated = authStore.updateUserStatus(targetId, status as AccountStatus);
    authStore.appendAuditLog({
      userId: req.auth!.userId,
      eventType: status === "suspended" ? "user_suspended" : "user_reactivated",
      actorRole: "ADMIN",
      identifierHint: target.email
        ? maskIdentifier("email", target.email)
        : target.mobile
        ? maskIdentifier("whatsapp", target.mobile)
        : target.id,
      ipAddress: getClientIp(req),
      userAgent: req.headers["user-agent"] ?? null,
      outcome: "ok",
      detail: `target=${targetId}`,
    });
    res.json({ user: updated });
  });

  app.get("/api/admin/audit-logs", requireAdmin, (_req: Request, res: Response) => {
    res.json({ logs: authStore.listAuditLogs(100) });
  });
}
