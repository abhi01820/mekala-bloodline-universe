const DEV_SESSION_FALLBACK = "dev-only-insecure-session-secret-change-in-production-32b";
const DEV_ACTION_FALLBACK = "dev-only-insecure-action-secret-change-in-production-32b";

export function getAppUrl(): string {
  const configured = process.env.APP_URL?.trim();
  if (configured) return configured.replace(/\/+$/, "");
  return "http://localhost:3000";
}

export function getAdminEmail(): string {
  return (process.env.ADMIN_EMAIL || "mekalafamily000@gmail.com").trim().toLowerCase();
}

export function getSessionSecret(): Uint8Array {
  const secret = process.env.SESSION_SECRET?.trim();
  if (!secret) {
    if (process.env.NODE_ENV === "production") {
      throw new Error("SESSION_SECRET environment variable must be set in production.");
    }
    return new TextEncoder().encode(DEV_SESSION_FALLBACK);
  }
  return new TextEncoder().encode(secret);
}

export function getActionTokenSecret(): string {
  const secret = process.env.ACTION_TOKEN_SECRET?.trim();
  if (!secret) {
    if (process.env.NODE_ENV === "production") {
      throw new Error("ACTION_TOKEN_SECRET environment variable must be set in production.");
    }
    return DEV_ACTION_FALLBACK;
  }
  return secret;
}

export function getGmailConfig() {
  const user = process.env.GMAIL_USER?.trim() || "";
  const appPassword = (process.env.GMAIL_APP_PASSWORD || "").replace(/\s+/g, "");
  const fromName = process.env.EMAIL_FROM_NAME?.trim() || "Our Family Tree";
  const configured =
    Boolean(user) &&
    Boolean(appPassword) &&
    !appPassword.includes("your-16-char");

  return {
    user,
    appPassword,
    fromName,
    recipient: getAdminEmail(),
    configured,
  };
}

export function getApprovalTokenTtlHours(): number {
  const raw = Number(process.env.APPROVAL_TOKEN_TTL_HOURS || "168");
  if (!Number.isFinite(raw) || raw < 1 || raw > 720) return 168;
  return Math.floor(raw);
}
