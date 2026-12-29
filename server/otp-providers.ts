import nodemailer from "nodemailer";

export interface OtpDispatchResult {
  delivered: boolean;
  provider: string;
  errorCode?: "not_configured" | "provider_rejected";
  message?: string;
}

export interface OtpChannelAvailability {
  emailConfigured: boolean;
  emailProvider: "resend" | "smtp" | "none";
  whatsappConfigured: boolean;
  whatsappProvider: "meta_cloud" | "none";
}

function getEmailProviderConfig(): "resend" | "smtp" | "none" {
  if (process.env.RESEND_API_KEY?.trim()) return "resend";
  if (
    process.env.SMTP_HOST?.trim() &&
    process.env.SMTP_PORT?.trim() &&
    process.env.SMTP_FROM?.trim()
  ) {
    return "smtp";
  }
  return "none";
}

function isWhatsAppConfigured(): boolean {
  return Boolean(
    process.env.WHATSAPP_ACCESS_TOKEN?.trim() &&
      process.env.WHATSAPP_PHONE_NUMBER_ID?.trim()
  );
}

export function getOtpChannelAvailability(): OtpChannelAvailability {
  const emailProvider = getEmailProviderConfig();
  const whatsappConfigured = isWhatsAppConfigured();
  return {
    emailConfigured: emailProvider !== "none",
    emailProvider,
    whatsappConfigured,
    whatsappProvider: whatsappConfigured ? "meta_cloud" : "none",
  };
}

export async function sendEmailOtp(params: {
  to: string;
  otp: string;
  purpose: "signup_verify" | "password_reset";
  expiresMinutes: number;
}): Promise<OtpDispatchResult> {
  const provider = getEmailProviderConfig();
  if (provider === "none") {
    return {
      delivered: false,
      provider: "none",
      errorCode: "not_configured",
      message:
        "Email OTP delivery is not configured on this server. Ask the administrator to set RESEND_API_KEY or SMTP settings.",
    };
  }

  const subject =
    params.purpose === "signup_verify"
      ? "POLYMATHISIAN — Verify your Reader account"
      : "POLYMATHISIAN — Password reset verification code";

  const textBody = [
    "POLYMATHISIAN — One Intelligence. Every Perspective.",
    "",
    params.purpose === "signup_verify"
      ? "Use the verification code below to activate your Reader account:"
      : "Use the verification code below to reset your password:",
    "",
    `    ${params.otp}`,
    "",
    `This code expires in ${params.expiresMinutes} minutes.`,
    "If you did not request this code, you can safely ignore this message.",
  ].join("\n");

  const configuredFrom = process.env.SMTP_FROM?.trim() || "";
  const sandboxFrom = "POLYMATHISIAN <onboarding@resend.dev>";
  const initialFrom =
    provider === "resend"
      ? configuredFrom && !configuredFrom.toLowerCase().includes(".local")
        ? configuredFrom
        : sandboxFrom
      : configuredFrom || "POLYMATHISIAN <no-reply@polymathisian.local>";

  if (provider === "resend") {
    const sendViaResend = async (fromAddr: string) =>
      fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${process.env.RESEND_API_KEY?.trim()}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from: fromAddr,
          to: [params.to],
          subject,
          text: textBody,
        }),
      });

    try {
      let res = await sendViaResend(initialFrom);
      let errBody = !res.ok
        ? ((await res.json().catch(() => ({}))) as { message?: unknown })
        : {};
      let rawMsg = typeof errBody.message === "string" ? errBody.message.trim() : "";

      // If SMTP_FROM is set to an unverified domain (e.g. a personal @gmail.com address),
      // retry once using Resend's official verified sandbox sender.
      if (
        !res.ok &&
        initialFrom !== sandboxFrom &&
        rawMsg.toLowerCase().includes("domain is not verified")
      ) {
        res = await sendViaResend(sandboxFrom);
        errBody = !res.ok
          ? ((await res.json().catch(() => ({}))) as { message?: unknown })
          : {};
        rawMsg = typeof errBody.message === "string" ? errBody.message.trim() : "";
      }

      if (!res.ok) {
        const lower = rawMsg.toLowerCase();
        let safeMessage = `Email OTP provider rejected the request (HTTP ${res.status}).`;
        if (lower.includes("api key") || res.status === 401) {
          safeMessage = "Invalid RESEND_API_KEY configured on the server. Please check your key.";
        } else if (lower.includes("only send testing emails") || lower.includes("verify a domain")) {
          safeMessage =
            "Resend sandbox mode can only send OTPs to your own Resend signup email. Enter that email address to test, or verify a custom domain in Resend to send to other recipients.";
        } else if (lower.includes("domain is not verified")) {
          safeMessage = "The configured SMTP_FROM sender domain is not verified in Resend yet.";
        } else if (rawMsg) {
          safeMessage = `Email OTP rejected (${res.status}): ${rawMsg.slice(0, 180)}`;
        }
        return {
          delivered: false,
          provider: "resend",
          errorCode: "provider_rejected",
          message: safeMessage,
        };
      }
      return { delivered: true, provider: "resend" };
    } catch {
      return {
        delivered: false,
        provider: "resend",
        errorCode: "provider_rejected",
        message: "Unable to reach email OTP provider right now.",
      };
    }
  }

  // SMTP transport
  try {
    const port = Number(process.env.SMTP_PORT);
    const secure = port === 465 || process.env.SMTP_SECURE?.trim().toLowerCase() === "true";
    const user = process.env.SMTP_USER?.trim();
    const pass = process.env.SMTP_PASS?.trim();

    const transporter = nodemailer.createTransport({
      host: process.env.SMTP_HOST?.trim(),
      port,
      secure,
      auth: user && pass ? { user, pass } : undefined,
      connectionTimeout: 10000,
      socketTimeout: 10000,
    });

    await transporter.sendMail({
      from: initialFrom,
      to: params.to,
      subject,
      text: textBody,
    });
    return { delivered: true, provider: "smtp" };
  } catch {
    return {
      delivered: false,
      provider: "smtp",
      errorCode: "provider_rejected",
      message: "SMTP server failed to accept the OTP email.",
    };
  }
}

export async function sendWhatsAppOtp(params: {
  toE164: string;
  otp: string;
  purpose: "signup_verify" | "password_reset";
  expiresMinutes: number;
}): Promise<OtpDispatchResult> {
  if (!isWhatsAppConfigured()) {
    return {
      delivered: false,
      provider: "none",
      errorCode: "not_configured",
      message:
        "WhatsApp OTP delivery requires an approved WhatsApp Business integration (WHATSAPP_ACCESS_TOKEN and WHATSAPP_PHONE_NUMBER_ID).",
    };
  }

  const accessToken = process.env.WHATSAPP_ACCESS_TOKEN!.trim();
  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID!.trim();
  const templateName = process.env.WHATSAPP_OTP_TEMPLATE_NAME?.trim() || "";
  const templateLang = process.env.WHATSAPP_OTP_TEMPLATE_LANG?.trim() || "en_US";
  const recipient = params.toE164.replace(/^\+/, "");

  const payload = templateName
    ? {
        messaging_product: "whatsapp",
        to: recipient,
        type: "template",
        template: {
          name: templateName,
          language: { code: templateLang },
          components: [
            {
              type: "body",
              parameters: [{ type: "text", text: params.otp }],
            },
            {
              type: "button",
              sub_type: "url",
              index: "0",
              parameters: [{ type: "text", text: params.otp }],
            },
          ],
        },
      }
    : {
        messaging_product: "whatsapp",
        to: recipient,
        type: "text",
        text: {
          preview_url: false,
          body: `POLYMATHISIAN verification code: ${params.otp}. Expires in ${params.expiresMinutes} minutes.`,
        },
      };

  try {
    const res = await fetch(
      `https://graph.facebook.com/v20.0/${encodeURIComponent(phoneNumberId)}/messages`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(payload),
      }
    );
    if (!res.ok) {
      return {
        delivered: false,
        provider: "meta_cloud",
        errorCode: "provider_rejected",
        message: "WhatsApp Business provider rejected the OTP message request.",
      };
    }
    return { delivered: true, provider: "meta_cloud" };
  } catch {
    return {
      delivered: false,
      provider: "meta_cloud",
      errorCode: "provider_rejected",
      message: "Unable to reach WhatsApp Business Cloud API right now.",
    };
  }
}

export async function dispatchOtp(params: {
  channel: "email" | "whatsapp";
  destination: string;
  otp: string;
  purpose: "signup_verify" | "password_reset";
  expiresMinutes: number;
}): Promise<OtpDispatchResult> {
  if (params.channel === "email") {
    return sendEmailOtp({
      to: params.destination,
      otp: params.otp,
      purpose: params.purpose,
      expiresMinutes: params.expiresMinutes,
    });
  }
  return sendWhatsAppOtp({
    toE164: params.destination,
    otp: params.otp,
    purpose: params.purpose,
    expiresMinutes: params.expiresMinutes,
  });
}
