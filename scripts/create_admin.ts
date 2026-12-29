/**
 * POLYMATHISIAN V2 — Secure Administrator Provisioning CLI
 *
 * Usage:
 *   npm run admin:create
 *   npm run admin:create -- --generate-temp-password
 *   or with env vars:
 *   ADMIN_NAME="POLYMATHISIAN Admin" ADMIN_IDENTIFIER="admin@polymathisian.com" npm run admin:create
 *
 * - Defaults administrator email to admin@polymathisian.com.
 * - When no password is provided (or --generate-temp-password is passed), generates a
 *   cryptographically secure temporary password, prints it ONLY to the operator's terminal
 *   stdout (never written to files, frontend code, or server logs), and forces a password
 *   change on first login (must_change_password = 1).
 * - Always enables mandatory TOTP MFA on every administrator account.
 */
import "dotenv/config";
import crypto from "crypto";
import readline from "readline";
import {
  buildTotpUri,
  encryptSecret,
  generateTotpSecret,
  hashPassword,
  normalizeIdentifier,
  validatePasswordStrength,
} from "../server/auth-crypto.ts";
import { authStore } from "../server/auth-store.ts";

const DEFAULT_ADMIN_NAME = "POLYMATHISIAN Administrator";
const DEFAULT_ADMIN_EMAIL = "admin@polymathisian.com";

function ask(rl: readline.Interface, prompt: string): Promise<string> {
  return new Promise((resolve) => rl.question(prompt, resolve));
}

function generateTemporaryPassword(): string {
  // High-entropy CSPRNG password guaranteed to satisfy uppercase, lowercase, digit, and symbol rules.
  const token = crypto.randomBytes(15).toString("base64url");
  return `Pm!${token}9a`;
}

async function main() {
  const args = new Set(process.argv.slice(2));
  const forceTempPassword = args.has("--generate-temp-password");
  const isInteractive = Boolean(process.stdin.isTTY && process.stdout.isTTY);

  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  try {
    const rawName =
      process.env.ADMIN_NAME ??
      (isInteractive && !forceTempPassword
        ? await ask(rl, `Admin full name [${DEFAULT_ADMIN_NAME}]: `)
        : "");
    const fullName = rawName.trim() || DEFAULT_ADMIN_NAME;

    const rawId =
      process.env.ADMIN_IDENTIFIER ??
      (isInteractive && !forceTempPassword
        ? await ask(rl, `Admin email or mobile [${DEFAULT_ADMIN_EMAIL}]: `)
        : "");
    const identifier = rawId.trim() || DEFAULT_ADMIN_EMAIL;

    let password = process.env.ADMIN_PASSWORD ?? "";
    let generatedTemp = false;

    if (forceTempPassword) {
      password = generateTemporaryPassword();
      generatedTemp = true;
    } else if (!password) {
      if (isInteractive) {
        const entered = await ask(
          rl,
          "Temporary/admin password (press Enter to auto-generate a secure temporary password): "
        );
        if (entered.trim()) {
          password = entered.trim();
        } else {
          password = generateTemporaryPassword();
          generatedTemp = true;
        }
      } else {
        password = generateTemporaryPassword();
        generatedTemp = true;
      }
    }

    const mustChangePassword =
      generatedTemp || process.env.ADMIN_MUST_CHANGE_PASSWORD === "true" || args.has("--require-change");

    if (fullName.length < 2) {
      throw new Error("Full name must be at least 2 characters.");
    }
    const normalized = normalizeIdentifier(identifier);
    if (!normalized) {
      throw new Error("Invalid email address or mobile number.");
    }
    const strengthErr = validatePasswordStrength(password);
    if (strengthErr) {
      throw new Error(strengthErr);
    }

    const totpSecret = generateTotpSecret(20);
    const passwordHash = await hashPassword(password);
    const admin = authStore.provisionAdminAtomic({
      fullName,
      email: normalized.channel === "email" ? normalized.value : null,
      mobile: normalized.channel === "whatsapp" ? normalized.value : null,
      passwordHash,
      mfaSecretEnc: encryptSecret(totpSecret),
      allowWhenAdminExists: true,
      mustChangePassword,
    });

    authStore.appendAuditLog({
      userId: admin.id,
      eventType: "admin_provisioned_cli",
      actorRole: "ADMIN",
      outcome: "ok",
      detail: mustChangePassword
        ? "Provisioned via scripts/create_admin.ts (temporary password; change required on first login)"
        : "Provisioned via scripts/create_admin.ts with mandatory TOTP MFA",
    });

    console.log("\n✅ Administrator account provisioned:");
    console.log(`   ID:                    ${admin.id}`);
    console.log(`   Role:                  ${admin.role}`);
    console.log(`   Account:               ${admin.email ?? admin.mobile}`);
    console.log(`   Password change req.:  ${mustChangePassword ? "YES (first login)" : "No"}`);

    if (generatedTemp) {
      console.log("\n🔑 One-time temporary password (shown ONLY here — store in your password manager):");
      console.log(`   Temporary password:    ${password}`);
    }

    console.log("\n🔐 Add this TOTP secret to your authenticator app (required on every login):");
    console.log(`   Secret:                ${totpSecret}`);
    console.log(`   URI:                   ${buildTotpUri(totpSecret, normalized.value, "POLYMATHISIAN")}`);
    console.log(
      "\n⚠️  Ensure AUTH_ENCRYPTION_KEY is set in your environment so MFA secrets stay decryptable across restarts.\n"
    );
  } finally {
    rl.close();
  }
}

main().catch((err) => {
  console.error("Admin provisioning failed:", err instanceof Error ? err.message : err);
  process.exit(1);
});
