import type { NextFunction, Request, Response } from "express";
import { authStore, type SessionRecord } from "./auth-store.ts";

export const SESSION_COOKIE_NAME = "poly_session";
export const MFA_COOKIE_NAME = "poly_mfa_pending";

declare global {
  namespace Express {
    interface Request {
      auth?: SessionRecord | null;
    }
  }
}

export function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const value = part.slice(idx + 1).trim();
    if (!key) continue;
    try {
      out[key] = decodeURIComponent(value);
    } catch {
      out[key] = value;
    }
  }
  return out;
}

export function isHttpsRequest(req: Request): boolean {
  if (req.secure) return true;
  const proto = String(req.headers["x-forwarded-proto"] || "").toLowerCase();
  return proto.split(",")[0].trim() === "https";
}

function appendSetCookie(res: Response, cookieValue: string): void {
  const existing = res.getHeader("Set-Cookie");
  if (!existing) {
    res.setHeader("Set-Cookie", [cookieValue]);
  } else if (Array.isArray(existing)) {
    res.setHeader("Set-Cookie", [...existing, cookieValue]);
  } else {
    res.setHeader("Set-Cookie", [String(existing), cookieValue]);
  }
}

export function setAuthCookie(
  req: Request,
  res: Response,
  name: string,
  value: string,
  maxAgeMs: number
): void {
  const secure = isHttpsRequest(req);
  const maxAgeSec = Math.max(0, Math.floor(maxAgeMs / 1000));
  const parts = [
    `${name}=${encodeURIComponent(value)}`,
    "Path=/",
    "HttpOnly",
    `Max-Age=${maxAgeSec}`,
  ];
  if (secure) {
    parts.push("Secure", "SameSite=None", "Partitioned");
  } else {
    parts.push("SameSite=Lax");
  }
  appendSetCookie(res, parts.join("; "));
}

export function clearAuthCookie(req: Request, res: Response, name: string): void {
  const secure = isHttpsRequest(req);
  const parts = [`${name}=`, "Path=/", "HttpOnly", "Max-Age=0"];
  if (secure) {
    parts.push("Secure", "SameSite=None", "Partitioned");
  } else {
    parts.push("SameSite=Lax");
  }
  appendSetCookie(res, parts.join("; "));
}

export function getClientIp(req: Request): string {
  const forwarded = String(req.headers["x-forwarded-for"] || "").split(",")[0].trim();
  return forwarded || req.socket.remoteAddress || "unknown";
}

export function attachSession(req: Request, _res: Response, next: NextFunction): void {
  const cookies = parseCookies(req.headers.cookie);
  const token = cookies[SESSION_COOKIE_NAME];
  if (!token) {
    req.auth = null;
    next();
    return;
  }
  req.auth = authStore.getActiveSession(token);
  next();
}

export function requireAuth(req: Request, res: Response, next: NextFunction): void {
  if (!req.auth) {
    res.status(401).json({ error: "Authentication required. Please sign in to continue." });
    return;
  }
  next();
}

export function requireAdmin(req: Request, res: Response, next: NextFunction): void {
  if (!req.auth) {
    res.status(401).json({ error: "Authentication required. Please sign in as an administrator." });
    return;
  }
  if (req.auth.role !== "ADMIN") {
    authStore.appendAuditLog({
      userId: req.auth.userId,
      eventType: "rbac_denied",
      actorRole: req.auth.role,
      ipAddress: getClientIp(req),
      userAgent: req.headers["user-agent"] ?? null,
      outcome: "denied",
      detail: `${req.method} ${req.path}`,
    });
    res.status(403).json({ error: "Access denied. Administrator permissions are required." });
    return;
  }
  if (req.auth.user.mfaEnabled && !req.auth.mfaVerified) {
    res.status(403).json({
      error: "Administrator MFA verification is required.",
      code: "MFA_REQUIRED",
    });
    return;
  }
  if (req.auth.user.mustChangePassword) {
    res.status(403).json({
      error: "You must change your temporary password before accessing administrator tools.",
      code: "PASSWORD_CHANGE_REQUIRED",
    });
    return;
  }
  next();
}

export function requireCsrfGuard(req: Request, res: Response, next: NextFunction): void {
  if (!["POST", "PUT", "PATCH", "DELETE"].includes(req.method.toUpperCase())) {
    next();
    return;
  }
  if (!req.path.startsWith("/api/")) {
    next();
    return;
  }

  const customHeader = String(req.headers["x-requested-with"] || "").toLowerCase();
  if (customHeader === "polymathisian") {
    next();
    return;
  }

  const origin = req.headers.origin;
  if (origin) {
    try {
      const originHost = new URL(origin).host.toLowerCase();
      const forwardedHost = String(req.headers["x-forwarded-host"] || "").split(",")[0].trim().toLowerCase();
      const host = String(req.headers.host || "").toLowerCase();
      if (originHost && (originHost === forwardedHost || originHost === host)) {
        next();
        return;
      }
    } catch {
      // Invalid Origin header falls through to rejection.
    }
  }

  // Allow non-browser CLI/smoke clients only when no browser session cookie is sent AND Origin is absent.
  if (!req.headers.cookie && !origin) {
    next();
    return;
  }

  res.status(403).json({ error: "Cross-site request blocked by CSRF protection." });
}

// ── Sliding-Window Rate Limiter ─────────────────────────────────────────────

interface RateBucket {
  hits: number[];
}

export function createRateLimiter(options: {
  windowMs: number;
  maxRequests: number;
  message?: string;
  keyFn?: (req: Request) => string;
}) {
  const buckets = new Map<string, RateBucket>();

  return (req: Request, res: Response, next: NextFunction): void => {
    const now = Date.now();
    const key = options.keyFn ? options.keyFn(req) : `${getClientIp(req)}:${req.path}`;
    const existing = buckets.get(key) ?? { hits: [] };
    existing.hits = existing.hits.filter((ts) => now - ts < options.windowMs);

    if (existing.hits.length >= options.maxRequests) {
      res.status(429).json({
        error: options.message ?? "Too many requests. Please wait a moment and try again.",
      });
      return;
    }

    existing.hits.push(now);
    buckets.set(key, existing);

    // Opportunistic cleanup so memory stays bounded.
    if (buckets.size > 5000) {
      for (const [k, b] of buckets.entries()) {
        if (b.hits.every((ts) => now - ts >= options.windowMs)) {
          buckets.delete(k);
        }
      }
    }

    next();
  };
}
