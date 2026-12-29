import crypto from "crypto";
import fs from "fs";
import { DatabaseSync } from "node:sqlite";
import { SCHEMA_FILE, SQLITE_DB_FILE } from "./config.ts";
import {
  generateOpaqueToken,
  hashOtpCode,
  safeEqualHex,
  sha256Hex,
} from "./auth-crypto.ts";

export type UserRole = "VIEWER" | "ADMIN";
export type AccountStatus = "pending_verification" | "active" | "suspended";
export type OtpChannel = "email" | "whatsapp" | "totp";
export type OtpPurpose = "signup_verify" | "password_reset" | "admin_mfa";

export interface AuthUserRow {
  id: string;
  fullName: string;
  email: string | null;
  mobile: string | null;
  passwordHash: string;
  role: UserRole;
  emailVerified: boolean;
  mobileVerified: boolean;
  accountStatus: AccountStatus;
  mfaEnabled: boolean;
  mfaSecretEnc: string | null;
  mustChangePassword: boolean;
  failedLoginAttempts: number;
  lockedUntil: string | null;
  lastLoginAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PublicUserDto {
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

export interface SessionRecord {
  id: string;
  userId: string;
  role: UserRole;
  mfaVerified: boolean;
  expiresAt: string;
  user: PublicUserDto;
}

export interface AuditLogEntry {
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

export const VIEWER_SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
export const ADMIN_SESSION_TTL_MS = 12 * 60 * 60 * 1000;
export const OTP_TTL_MS = 10 * 60 * 1000;
export const MFA_PENDING_TTL_MS = 5 * 60 * 1000;
export const PASSWORD_RESET_TTL_MS = 15 * 60 * 1000;
export const MAX_FAILED_LOGINS = 5;
export const ACCOUNT_LOCK_MS = 15 * 60 * 1000;

function mapUserRow(row: Record<string, unknown>): AuthUserRow {
  return {
    id: String(row.id),
    fullName: String(row.full_name),
    email: row.email ? String(row.email) : null,
    mobile: row.mobile ? String(row.mobile) : null,
    passwordHash: String(row.password_hash),
    role: row.role === "ADMIN" ? "ADMIN" : "VIEWER",
    emailVerified: Number(row.email_verified) === 1,
    mobileVerified: Number(row.mobile_verified) === 1,
    accountStatus:
      row.account_status === "active" || row.account_status === "suspended"
        ? row.account_status
        : "pending_verification",
    mfaEnabled: Number(row.mfa_enabled) === 1,
    mfaSecretEnc: row.mfa_secret_enc ? String(row.mfa_secret_enc) : null,
    mustChangePassword: Number(row.must_change_password ?? 0) === 1,
    failedLoginAttempts: Number(row.failed_login_attempts ?? 0),
    lockedUntil: row.locked_until ? String(row.locked_until) : null,
    lastLoginAt: row.last_login_at ? String(row.last_login_at) : null,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

export function toPublicUser(user: AuthUserRow): PublicUserDto {
  return {
    id: user.id,
    fullName: user.fullName,
    email: user.email,
    mobile: user.mobile,
    role: user.role,
    emailVerified: user.emailVerified,
    mobileVerified: user.mobileVerified,
    accountStatus: user.accountStatus,
    mfaEnabled: user.mfaEnabled,
    mustChangePassword: user.mustChangePassword,
    lastLoginAt: user.lastLoginAt,
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
  };
}

class AuthStore {
  private sqlite: DatabaseSync;

  constructor() {
    this.sqlite = new DatabaseSync(SQLITE_DB_FILE);
    this.sqlite.exec("PRAGMA journal_mode = DELETE; PRAGMA synchronous = FULL; PRAGMA busy_timeout = 5000; PRAGMA foreign_keys = ON;");
    if (fs.existsSync(SCHEMA_FILE)) {
      this.sqlite.exec(fs.readFileSync(SCHEMA_FILE, "utf-8"));
    }
    this.migrateLegacySchema();
  }

  private migrateLegacySchema(): void {
    const userCols = this.sqlite.prepare("PRAGMA table_info(users)").all() as Array<{ name: string }>;
    const hasMustChange = userCols.some((c) => c.name === "must_change_password");
    if (!hasMustChange) {
      this.sqlite.exec("ALTER TABLE users ADD COLUMN must_change_password INTEGER NOT NULL DEFAULT 0");
    }

    const usersMeta = this.sqlite
      .prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'users'")
      .get() as { sql?: string } | undefined;
    const sessionsMeta = this.sqlite
      .prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'authentication_sessions'")
      .get() as { sql?: string } | undefined;

    const needsUsersRoleMigration = Boolean(usersMeta?.sql && !usersMeta.sql.includes("'VIEWER'"));
    const needsSessionsRoleMigration = Boolean(
      sessionsMeta?.sql && !sessionsMeta.sql.includes("'VIEWER'")
    );

    if (!needsUsersRoleMigration && !needsSessionsRoleMigration) {
      return;
    }

    this.sqlite.exec("PRAGMA foreign_keys = OFF;");
    this.sqlite.exec("BEGIN IMMEDIATE TRANSACTION;");
    try {
      if (needsUsersRoleMigration) {
        this.sqlite.exec(`
          CREATE TABLE users_new (
            id TEXT PRIMARY KEY,
            full_name TEXT NOT NULL,
            email TEXT UNIQUE,
            mobile TEXT UNIQUE,
            password_hash TEXT NOT NULL,
            role TEXT NOT NULL DEFAULT 'VIEWER' CHECK (role IN ('VIEWER', 'ADMIN')),
            email_verified INTEGER NOT NULL DEFAULT 0,
            mobile_verified INTEGER NOT NULL DEFAULT 0,
            account_status TEXT NOT NULL DEFAULT 'pending_verification' CHECK (account_status IN ('pending_verification', 'active', 'suspended')),
            mfa_enabled INTEGER NOT NULL DEFAULT 0,
            mfa_secret_enc TEXT,
            must_change_password INTEGER NOT NULL DEFAULT 0,
            failed_login_attempts INTEGER NOT NULL DEFAULT 0,
            locked_until TEXT,
            last_login_at TEXT,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL,
            CHECK (email IS NOT NULL OR mobile IS NOT NULL)
          );
          INSERT INTO users_new (
            id, full_name, email, mobile, password_hash, role,
            email_verified, mobile_verified, account_status,
            mfa_enabled, mfa_secret_enc, must_change_password,
            failed_login_attempts, locked_until, last_login_at,
            created_at, updated_at
          )
          SELECT
            id, full_name, email, mobile, password_hash,
            CASE WHEN role = 'ADMIN' THEN 'ADMIN' ELSE 'VIEWER' END,
            email_verified, mobile_verified, account_status,
            mfa_enabled, mfa_secret_enc, COALESCE(must_change_password, 0),
            failed_login_attempts, locked_until, last_login_at,
            created_at, updated_at
          FROM users;
          DROP TABLE users;
          ALTER TABLE users_new RENAME TO users;
          CREATE INDEX IF NOT EXISTS idx_users_role ON users(role, account_status);
          CREATE INDEX IF NOT EXISTS idx_users_created ON users(created_at DESC);
        `);
      }

      if (needsSessionsRoleMigration) {
        this.sqlite.exec(`
          CREATE TABLE authentication_sessions_new (
            id TEXT PRIMARY KEY,
            user_id TEXT NOT NULL,
            token_hash TEXT NOT NULL UNIQUE,
            role TEXT NOT NULL CHECK (role IN ('VIEWER', 'ADMIN')),
            mfa_verified INTEGER NOT NULL DEFAULT 0,
            ip_address TEXT,
            user_agent TEXT,
            created_at TEXT NOT NULL,
            expires_at TEXT NOT NULL,
            revoked_at TEXT,
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
          );
          INSERT INTO authentication_sessions_new (
            id, user_id, token_hash, role, mfa_verified,
            ip_address, user_agent, created_at, expires_at, revoked_at
          )
          SELECT
            id, user_id, token_hash,
            CASE WHEN role = 'ADMIN' THEN 'ADMIN' ELSE 'VIEWER' END,
            mfa_verified, ip_address, user_agent, created_at, expires_at, revoked_at
          FROM authentication_sessions;
          DROP TABLE authentication_sessions;
          ALTER TABLE authentication_sessions_new RENAME TO authentication_sessions;
          CREATE INDEX IF NOT EXISTS idx_auth_sessions_user ON authentication_sessions(user_id, revoked_at);
          CREATE INDEX IF NOT EXISTS idx_auth_sessions_expires ON authentication_sessions(expires_at);
        `);
      }

      this.sqlite.exec("COMMIT;");
    } catch (err) {
      this.sqlite.exec("ROLLBACK;");
      throw err;
    } finally {
      this.sqlite.exec("PRAGMA foreign_keys = ON;");
    }
  }

  public hasAnyAdmin(): boolean {
    const row = this.sqlite
      .prepare("SELECT COUNT(*) as cnt FROM users WHERE role = 'ADMIN' AND account_status != 'suspended'")
      .get() as { cnt: number };
    return Number(row?.cnt ?? 0) > 0;
  }

  public findUserByEmailOrMobile(channel: "email" | "whatsapp", value: string): AuthUserRow | null {
    const col = channel === "email" ? "email" : "mobile";
    const row = this.sqlite
      .prepare(`SELECT * FROM users WHERE ${col} = ? LIMIT 1`)
      .get(value) as Record<string, unknown> | undefined;
    return row ? mapUserRow(row) : null;
  }

  public findUserById(userId: string): AuthUserRow | null {
    const row = this.sqlite
      .prepare("SELECT * FROM users WHERE id = ? LIMIT 1")
      .get(userId) as Record<string, unknown> | undefined;
    return row ? mapUserRow(row) : null;
  }

  public createViewerAccount(params: {
    fullName: string;
    email: string | null;
    mobile: string | null;
    passwordHash: string;
  }): AuthUserRow {
    const now = new Date().toISOString();
    const id = `usr_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
    // Role is ALWAYS hardcoded to 'VIEWER' for public registration.
    this.sqlite
      .prepare(
        `INSERT INTO users (
           id, full_name, email, mobile, password_hash, role,
           email_verified, mobile_verified, account_status,
           mfa_enabled, mfa_secret_enc, must_change_password, failed_login_attempts,
           created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, 'VIEWER', 0, 0, 'pending_verification', 0, NULL, 0, 0, ?, ?)`
      )
      .run(id, params.fullName, params.email, params.mobile, params.passwordHash, now, now);

    return this.findUserById(id)!;
  }

  public updatePendingViewerCredentials(params: {
    userId: string;
    fullName: string;
    passwordHash: string;
  }): AuthUserRow {
    const now = new Date().toISOString();
    this.sqlite
      .prepare(
        `UPDATE users
         SET full_name = ?, password_hash = ?, updated_at = ?
         WHERE id = ? AND role = 'VIEWER' AND account_status = 'pending_verification'`
      )
      .run(params.fullName, params.passwordHash, now, params.userId);
    return this.findUserById(params.userId)!;
  }

  public provisionAdminAtomic(params: {
    fullName: string;
    email: string | null;
    mobile: string | null;
    passwordHash: string;
    mfaSecretEnc: string;
    allowWhenAdminExists: boolean;
    mustChangePassword?: boolean;
  }): AuthUserRow {
    const now = new Date().toISOString();
    const mustChange = params.mustChangePassword ? 1 : 0;
    this.sqlite.exec("BEGIN IMMEDIATE TRANSACTION");
    try {
      if (!params.allowWhenAdminExists) {
        const cnt = this.sqlite
          .prepare("SELECT COUNT(*) as cnt FROM users WHERE role = 'ADMIN' AND account_status != 'suspended'")
          .get() as { cnt: number };
        if (Number(cnt?.cnt ?? 0) > 0) {
          throw new Error("ADMIN_ALREADY_EXISTS");
        }
      }

      const existing = params.email
        ? this.findUserByEmailOrMobile("email", params.email)
        : params.mobile
        ? this.findUserByEmailOrMobile("whatsapp", params.mobile)
        : null;

      if (existing) {
        this.sqlite
          .prepare(
            `UPDATE users
             SET full_name = ?, password_hash = ?, role = 'ADMIN',
                 email_verified = CASE WHEN email IS NOT NULL THEN 1 ELSE email_verified END,
                 mobile_verified = CASE WHEN mobile IS NOT NULL THEN 1 ELSE mobile_verified END,
                 account_status = 'active', mfa_enabled = 1, mfa_secret_enc = ?,
                 must_change_password = ?, failed_login_attempts = 0, locked_until = NULL, updated_at = ?
             WHERE id = ?`
          )
          .run(params.fullName, params.passwordHash, params.mfaSecretEnc, mustChange, now, existing.id);
        this.sqlite.exec("COMMIT");
        return this.findUserById(existing.id)!;
      }

      const id = `adm_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
      this.sqlite
        .prepare(
          `INSERT INTO users (
             id, full_name, email, mobile, password_hash, role,
             email_verified, mobile_verified, account_status,
             mfa_enabled, mfa_secret_enc, must_change_password, failed_login_attempts,
             created_at, updated_at
           ) VALUES (?, ?, ?, ?, ?, 'ADMIN', ?, ?, 'active', 1, ?, ?, 0, ?, ?)`
        )
        .run(
          id,
          params.fullName,
          params.email,
          params.mobile,
          params.passwordHash,
          params.email ? 1 : 0,
          params.mobile ? 1 : 0,
          params.mfaSecretEnc,
          mustChange,
          now,
          now
        );
      this.sqlite.exec("COMMIT");
      return this.findUserById(id)!;
    } catch (err) {
      this.sqlite.exec("ROLLBACK");
      throw err;
    }
  }

  public recordFailedLogin(user: AuthUserRow): { lockedUntil: string | null } {
    const attempts = user.failedLoginAttempts + 1;
    const lockedUntil =
      attempts >= MAX_FAILED_LOGINS ? new Date(Date.now() + ACCOUNT_LOCK_MS).toISOString() : null;
    const now = new Date().toISOString();
    this.sqlite
      .prepare(
        `UPDATE users
         SET failed_login_attempts = ?, locked_until = ?, updated_at = ?
         WHERE id = ?`
      )
      .run(attempts >= MAX_FAILED_LOGINS ? 0 : attempts, lockedUntil, now, user.id);
    return { lockedUntil };
  }

  public recordSuccessfulLogin(userId: string): void {
    const now = new Date().toISOString();
    this.sqlite
      .prepare(
        `UPDATE users
         SET failed_login_attempts = 0, locked_until = NULL, last_login_at = ?, updated_at = ?
         WHERE id = ?`
      )
      .run(now, now, userId);
  }

  public updateUserProfile(userId: string, fullName: string): PublicUserDto | null {
    const now = new Date().toISOString();
    this.sqlite
      .prepare("UPDATE users SET full_name = ?, updated_at = ? WHERE id = ?")
      .run(fullName, now, userId);
    const updated = this.findUserById(userId);
    return updated ? toPublicUser(updated) : null;
  }

  public updateUserPasswordAndRevokeSessions(userId: string, passwordHash: string): void {
    const now = new Date().toISOString();
    this.sqlite.exec("BEGIN IMMEDIATE TRANSACTION");
    try {
      this.sqlite
        .prepare(
          `UPDATE users
           SET password_hash = ?, must_change_password = 0, failed_login_attempts = 0, locked_until = NULL, updated_at = ?
           WHERE id = ?`
        )
        .run(passwordHash, now, userId);
      this.sqlite
        .prepare("UPDATE authentication_sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL")
        .run(now, userId);
      this.sqlite.exec("COMMIT");
    } catch (err) {
      this.sqlite.exec("ROLLBACK");
      throw err;
    }
  }

  // ── OTP Challenges ──────────────────────────────────────────────────────────

  public createOtpChallenge(params: {
    userId: string;
    channel: OtpChannel;
    destination: string;
    purpose: OtpPurpose;
    code: string;
    ttlMs?: number;
    maxAttempts?: number;
  }): { challengeId: string; expiresAt: string } {
    const now = new Date().toISOString();
    const challengeId = `otp_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
    const expiresAt = new Date(Date.now() + (params.ttlMs ?? OTP_TTL_MS)).toISOString();
    const codeHash = hashOtpCode(challengeId, params.code);

    // Invalidate any prior active challenge for the same user + purpose.
    this.sqlite
      .prepare(
        `UPDATE otp_challenges
         SET consumed_at = ?
         WHERE user_id = ? AND purpose = ? AND consumed_at IS NULL`
      )
      .run(now, params.userId, params.purpose);

    this.sqlite
      .prepare(
        `INSERT INTO otp_challenges (
           id, user_id, channel, destination, purpose, code_hash,
           attempts, max_attempts, consumed_at, expires_at, created_at
         ) VALUES (?, ?, ?, ?, ?, ?, 0, ?, NULL, ?, ?)`
      )
      .run(
        challengeId,
        params.userId,
        params.channel,
        params.destination,
        params.purpose,
        codeHash,
        params.maxAttempts ?? 5,
        expiresAt,
        now
      );

    return { challengeId, expiresAt };
  }

  public verifyAndConsumeOtp(params: {
    destination: string;
    purpose: OtpPurpose;
    code: string;
  }): { ok: true; userId: string; channel: OtpChannel; challengeId: string } | { ok: false; reason: string } {
    const now = new Date().toISOString();
    this.sqlite.exec("BEGIN IMMEDIATE TRANSACTION");
    try {
      const row = this.sqlite
        .prepare(
          `SELECT * FROM otp_challenges
           WHERE destination = ? AND purpose = ? AND consumed_at IS NULL
           ORDER BY created_at DESC LIMIT 1`
        )
        .get(params.destination, params.purpose) as Record<string, unknown> | undefined;

      if (!row) {
        this.sqlite.exec("ROLLBACK");
        return { ok: false, reason: "No active verification code found. Request a new OTP." };
      }

      const id = String(row.id);
      const userId = String(row.user_id ?? "");
      const channel = String(row.channel) as OtpChannel;
      const attempts = Number(row.attempts ?? 0);
      const maxAttempts = Number(row.max_attempts ?? 5);
      const expiresAt = String(row.expires_at);
      const storedHash = String(row.code_hash);

      if (expiresAt <= now) {
        this.sqlite.prepare("UPDATE otp_challenges SET consumed_at = ? WHERE id = ?").run(now, id);
        this.sqlite.exec("COMMIT");
        return { ok: false, reason: "This OTP has expired. Request a new code." };
      }

      if (attempts >= maxAttempts) {
        this.sqlite.prepare("UPDATE otp_challenges SET consumed_at = ? WHERE id = ?").run(now, id);
        this.sqlite.exec("COMMIT");
        return { ok: false, reason: "Too many incorrect attempts. Request a new OTP." };
      }

      const candidateHash = hashOtpCode(id, params.code);
      if (!safeEqualHex(storedHash, candidateHash)) {
        const nextAttempts = attempts + 1;
        this.sqlite
          .prepare(
            "UPDATE otp_challenges SET attempts = ?, consumed_at = ? WHERE id = ?"
          )
          .run(nextAttempts, nextAttempts >= maxAttempts ? now : null, id);
        this.sqlite.exec("COMMIT");
        const left = Math.max(0, maxAttempts - nextAttempts);
        return {
          ok: false,
          reason:
            left > 0
              ? `Invalid verification code. ${left} attempt${left === 1 ? "" : "s"} remaining.`
              : "Too many incorrect attempts. Request a new OTP.",
        };
      }

      this.sqlite.prepare("UPDATE otp_challenges SET consumed_at = ? WHERE id = ?").run(now, id);
      this.sqlite.exec("COMMIT");
      return { ok: true, userId, channel, challengeId: id };
    } catch (err) {
      this.sqlite.exec("ROLLBACK");
      throw err;
    }
  }

  public activateVerifiedUser(userId: string, channel: OtpChannel): PublicUserDto | null {
    const now = new Date().toISOString();
    this.sqlite.exec("BEGIN IMMEDIATE TRANSACTION");
    try {
      const col = channel === "whatsapp" ? "mobile_verified" : "email_verified";
      this.sqlite
        .prepare(
          `UPDATE users
           SET ${col} = 1, account_status = CASE WHEN account_status = 'pending_verification' THEN 'active' ELSE account_status END, updated_at = ?
           WHERE id = ?`
        )
        .run(now, userId);
      this.sqlite.exec("COMMIT");
      const user = this.findUserById(userId);
      return user ? toPublicUser(user) : null;
    } catch (err) {
      this.sqlite.exec("ROLLBACK");
      throw err;
    }
  }

  public consumePendingMfaChallenge(rawToken: string): AuthUserRow | null {
    const now = new Date().toISOString();
    const tokenHash = sha256Hex(rawToken);
    const row = this.sqlite
      .prepare(
        `SELECT * FROM otp_challenges
         WHERE purpose = 'admin_mfa' AND code_hash = ? AND consumed_at IS NULL AND expires_at > ?
         LIMIT 1`
      )
      .get(tokenHash, now) as Record<string, unknown> | undefined;
    if (!row || !row.user_id) return null;
    return this.findUserById(String(row.user_id));
  }

  public createAdminMfaPendingToken(userId: string): { rawToken: string; expiresAt: string } {
    const now = new Date().toISOString();
    const rawToken = generateOpaqueToken(32);
    const challengeId = `mfa_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
    const expiresAt = new Date(Date.now() + MFA_PENDING_TTL_MS).toISOString();
    this.sqlite
      .prepare(
        `UPDATE otp_challenges
         SET consumed_at = ?
         WHERE user_id = ? AND purpose = 'admin_mfa' AND consumed_at IS NULL`
      )
      .run(now, userId);
    this.sqlite
      .prepare(
        `INSERT INTO otp_challenges (
           id, user_id, channel, destination, purpose, code_hash,
           attempts, max_attempts, consumed_at, expires_at, created_at
         ) VALUES (?, ?, 'totp', 'admin_totp', 'admin_mfa', ?, 0, 5, NULL, ?, ?)`
      )
      .run(challengeId, userId, sha256Hex(rawToken), expiresAt, now);
    return { rawToken, expiresAt };
  }

  public markAdminMfaConsumed(rawToken: string): void {
    const now = new Date().toISOString();
    this.sqlite
      .prepare(
        "UPDATE otp_challenges SET consumed_at = ? WHERE purpose = 'admin_mfa' AND code_hash = ?"
      )
      .run(now, sha256Hex(rawToken));
  }

  public registerFailedMfaAttempt(rawToken: string): { exhausted: boolean } {
    const now = new Date().toISOString();
    const tokenHash = sha256Hex(rawToken);
    const row = this.sqlite
      .prepare(
        "SELECT id, attempts, max_attempts FROM otp_challenges WHERE purpose = 'admin_mfa' AND code_hash = ? AND consumed_at IS NULL"
      )
      .get(tokenHash) as { id: string; attempts: number; max_attempts: number } | undefined;
    if (!row) return { exhausted: true };
    const next = Number(row.attempts) + 1;
    const exhausted = next >= Number(row.max_attempts);
    this.sqlite
      .prepare("UPDATE otp_challenges SET attempts = ?, consumed_at = ? WHERE id = ?")
      .run(next, exhausted ? now : null, row.id);
    return { exhausted };
  }

  // ── Password Reset Requests ─────────────────────────────────────────────────

  public createPasswordResetRequest(params: {
    userId: string;
    channel: "email" | "whatsapp";
    destination: string;
    challengeId: string;
  }): void {
    const now = new Date().toISOString();
    const id = `pwr_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
    const expiresAt = new Date(Date.now() + PASSWORD_RESET_TTL_MS).toISOString();
    this.sqlite
      .prepare(
        `INSERT INTO password_reset_requests (
           id, user_id, channel, destination, challenge_id, reset_token_hash,
           verified_at, completed_at, expires_at, created_at
         ) VALUES (?, ?, ?, ?, ?, NULL, NULL, NULL, ?, ?)`
      )
      .run(id, params.userId, params.channel, params.destination, params.challengeId, expiresAt, now);
  }

  public completePasswordResetTransactional(params: {
    destination: string;
    code: string;
    newPasswordHash: string;
  }): { ok: true; userId: string } | { ok: false; reason: string } {
    const now = new Date().toISOString();
    this.sqlite.exec("BEGIN IMMEDIATE TRANSACTION");
    try {
      const challenge = this.sqlite
        .prepare(
          `SELECT * FROM otp_challenges
           WHERE destination = ? AND purpose = 'password_reset' AND consumed_at IS NULL
           ORDER BY created_at DESC LIMIT 1`
        )
        .get(params.destination) as Record<string, unknown> | undefined;

      if (!challenge) {
        this.sqlite.exec("ROLLBACK");
        return { ok: false, reason: "Invalid or expired reset code." };
      }

      const challengeId = String(challenge.id);
      const userId = String(challenge.user_id ?? "");
      const attempts = Number(challenge.attempts ?? 0);
      const maxAttempts = Number(challenge.max_attempts ?? 5);
      const expiresAt = String(challenge.expires_at);
      const storedHash = String(challenge.code_hash);

      if (expiresAt <= now || attempts >= maxAttempts) {
        this.sqlite
          .prepare("UPDATE otp_challenges SET consumed_at = ? WHERE id = ?")
          .run(now, challengeId);
        this.sqlite.exec("COMMIT");
        return { ok: false, reason: "This reset code has expired. Request a new code." };
      }

      if (!safeEqualHex(storedHash, hashOtpCode(challengeId, params.code))) {
        const nextAttempts = attempts + 1;
        this.sqlite
          .prepare("UPDATE otp_challenges SET attempts = ?, consumed_at = ? WHERE id = ?")
          .run(nextAttempts, nextAttempts >= maxAttempts ? now : null, challengeId);
        this.sqlite.exec("COMMIT");
        return { ok: false, reason: "Invalid verification code." };
      }

      this.sqlite
        .prepare("UPDATE otp_challenges SET consumed_at = ? WHERE id = ?")
        .run(now, challengeId);
      this.sqlite
        .prepare(
          `UPDATE password_reset_requests
           SET verified_at = ?, completed_at = ?
           WHERE challenge_id = ?`
        )
        .run(now, now, challengeId);
      this.sqlite
        .prepare(
          `UPDATE users
           SET password_hash = ?, must_change_password = 0, failed_login_attempts = 0, locked_until = NULL, updated_at = ?
           WHERE id = ?`
        )
        .run(params.newPasswordHash, now, userId);
      // Invalidate all existing sessions after password reset.
      this.sqlite
        .prepare(
          "UPDATE authentication_sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL"
        )
        .run(now, userId);
      this.sqlite.exec("COMMIT");
      return { ok: true, userId };
    } catch (err) {
      this.sqlite.exec("ROLLBACK");
      throw err;
    }
  }

  // ── Sessions ────────────────────────────────────────────────────────────────

  public createSession(params: {
    user: AuthUserRow;
    mfaVerified: boolean;
    ipAddress: string | null;
    userAgent: string | null;
  }): { rawToken: string; expiresAt: string; ttlMs: number } {
    const now = new Date().toISOString();
    const rawToken = generateOpaqueToken(32);
    const tokenHash = sha256Hex(rawToken);
    const ttlMs = params.user.role === "ADMIN" ? ADMIN_SESSION_TTL_MS : VIEWER_SESSION_TTL_MS;
    const expiresAt = new Date(Date.now() + ttlMs).toISOString();
    const sessionId = `ses_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;

    this.sqlite
      .prepare(
        `INSERT INTO authentication_sessions (
           id, user_id, token_hash, role, mfa_verified,
           ip_address, user_agent, created_at, expires_at, revoked_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)`
      )
      .run(
        sessionId,
        params.user.id,
        tokenHash,
        params.user.role,
        params.mfaVerified ? 1 : 0,
        params.ipAddress ? params.ipAddress.slice(0, 128) : null,
        params.userAgent ? params.userAgent.slice(0, 300) : null,
        now,
        expiresAt
      );

    return { rawToken, expiresAt, ttlMs };
  }

  public getActiveSession(rawToken: string): SessionRecord | null {
    if (!rawToken) return null;
    const now = new Date().toISOString();
    const tokenHash = sha256Hex(rawToken);
    const row = this.sqlite
      .prepare(
        `SELECT s.id as session_id, s.user_id, s.role as session_role, s.mfa_verified, s.expires_at,
                u.*
         FROM authentication_sessions s
         JOIN users u ON u.id = s.user_id
         WHERE s.token_hash = ? AND s.revoked_at IS NULL AND s.expires_at > ?
         LIMIT 1`
      )
      .get(tokenHash, now) as Record<string, unknown> | undefined;
    if (!row) return null;

    const user = mapUserRow(row);
    if (user.accountStatus !== "active") return null;

    return {
      id: String(row.session_id),
      userId: user.id,
      role: user.role,
      mfaVerified: Number(row.mfa_verified) === 1,
      expiresAt: String(row.expires_at),
      user: toPublicUser(user),
    };
  }

  public revokeSessionByToken(rawToken: string): void {
    if (!rawToken) return;
    const now = new Date().toISOString();
    this.sqlite
      .prepare("UPDATE authentication_sessions SET revoked_at = ? WHERE token_hash = ? AND revoked_at IS NULL")
      .run(now, sha256Hex(rawToken));
  }

  public revokeAllUserSessions(userId: string): void {
    const now = new Date().toISOString();
    this.sqlite
      .prepare("UPDATE authentication_sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL")
      .run(now, userId);
  }

  // ── Admin User Management & Audit Logs ──────────────────────────────────────

  public listUsers(limit = 200): PublicUserDto[] {
    const rows = this.sqlite
      .prepare("SELECT * FROM users ORDER BY created_at DESC LIMIT ?")
      .all(Math.min(Math.max(limit, 1), 500)) as Array<Record<string, unknown>>;
    return rows.map((r) => toPublicUser(mapUserRow(r)));
  }

  public updateUserStatus(userId: string, status: AccountStatus): PublicUserDto | null {
    const now = new Date().toISOString();
    this.sqlite
      .prepare("UPDATE users SET account_status = ?, updated_at = ? WHERE id = ?")
      .run(status, now, userId);
    if (status === "suspended") {
      this.revokeAllUserSessions(userId);
    }
    const updated = this.findUserById(userId);
    return updated ? toPublicUser(updated) : null;
  }

  public appendAuditLog(params: {
    userId?: string | null;
    eventType: string;
    actorRole?: string | null;
    identifierHint?: string | null;
    ipAddress?: string | null;
    userAgent?: string | null;
    outcome: "ok" | "denied" | "error";
    detail?: string;
  }): void {
    const now = new Date().toISOString();
    const id = `aud_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
    this.sqlite
      .prepare(
        `INSERT INTO authentication_audit_logs (
           id, user_id, event_type, actor_role, identifier_hint,
           ip_address, user_agent, outcome, detail, created_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        id,
        params.userId ?? null,
        params.eventType,
        params.actorRole ?? null,
        params.identifierHint ?? null,
        params.ipAddress ? params.ipAddress.slice(0, 128) : null,
        params.userAgent ? params.userAgent.slice(0, 300) : null,
        params.outcome,
        (params.detail ?? "").slice(0, 500),
        now
      );
  }

  public listAuditLogs(limit = 60): AuditLogEntry[] {
    const rows = this.sqlite
      .prepare("SELECT * FROM authentication_audit_logs ORDER BY created_at DESC LIMIT ?")
      .all(Math.min(Math.max(limit, 1), 200)) as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      id: String(r.id),
      userId: r.user_id ? String(r.user_id) : null,
      eventType: String(r.event_type),
      actorRole: r.actor_role ? String(r.actor_role) : null,
      identifierHint: r.identifier_hint ? String(r.identifier_hint) : null,
      ipAddress: r.ip_address ? String(r.ip_address) : null,
      outcome: r.outcome === "denied" || r.outcome === "error" ? r.outcome : "ok",
      detail: String(r.detail ?? ""),
      createdAt: String(r.created_at),
    }));
  }

  public getUserStats(): {
    totalUsers: number;
    viewers: number;
    admins: number;
    activeUsers: number;
    pendingUsers: number;
    suspendedUsers: number;
  } {
    const row = this.sqlite
      .prepare(
        `SELECT
           COUNT(*) as total,
           SUM(CASE WHEN role = 'VIEWER' THEN 1 ELSE 0 END) as viewers,
           SUM(CASE WHEN role = 'ADMIN' THEN 1 ELSE 0 END) as admins,
           SUM(CASE WHEN account_status = 'active' THEN 1 ELSE 0 END) as active,
           SUM(CASE WHEN account_status = 'pending_verification' THEN 1 ELSE 0 END) as pending,
           SUM(CASE WHEN account_status = 'suspended' THEN 1 ELSE 0 END) as suspended
         FROM users`
      )
      .get() as Record<string, unknown>;
    return {
      totalUsers: Number(row?.total ?? 0),
      viewers: Number(row?.viewers ?? 0),
      admins: Number(row?.admins ?? 0),
      activeUsers: Number(row?.active ?? 0),
      pendingUsers: Number(row?.pending ?? 0),
      suspendedUsers: Number(row?.suspended ?? 0),
    };
  }
}

export const authStore = new AuthStore();
