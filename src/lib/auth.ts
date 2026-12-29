import crypto from "crypto";
import bcrypt from "bcryptjs";
import { SignJWT, jwtVerify } from "jose";
import { cookies } from "next/headers";
import { getActionTokenSecret, getApprovalTokenTtlHours, getSessionSecret } from "./env";

export const SESSION_COOKIE_NAME = "mekala_admin_session";

export interface AdminSessionPayload {
  userId: string;
  email: string;
  name: string;
  role: string;
}

export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, 12);
}

export async function verifyPassword(password: string, hash: string): Promise<boolean> {
  return bcrypt.compare(password, hash);
}

export async function createSessionToken(payload: AdminSessionPayload): Promise<string> {
  return new SignJWT({
    sub: payload.userId,
    email: payload.email,
    name: payload.name,
    role: payload.role,
  })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime("24h")
    .sign(getSessionSecret());
}

export async function verifySessionToken(token: string): Promise<AdminSessionPayload | null> {
  try {
    const { payload } = await jwtVerify(token, getSessionSecret());
    if (
      typeof payload.sub !== "string" ||
      typeof payload.email !== "string" ||
      typeof payload.name !== "string" ||
      typeof payload.role !== "string"
    ) {
      return null;
    }
    return {
      userId: payload.sub,
      email: payload.email,
      name: payload.name,
      role: payload.role,
    };
  } catch {
    return null;
  }
}

export async function getAdminSession(): Promise<AdminSessionPayload | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  if (!token) return null;
  const session = await verifySessionToken(token);
  if (!session || session.role !== "ADMIN") return null;
  return session;
}

export function getSessionCookieOptions() {
  return {
    name: SESSION_COOKIE_NAME,
    httpOnly: true,
    sameSite: "lax" as const,
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 24, // 24 hours
  };
}

/**
 * Generates SHA-256 HMAC hash for single-use Gmail approval/rejection tokens.
 * Raw tokens are NEVER stored in the database.
 */
export function hashActionToken(rawToken: string): string {
  return crypto
    .createHmac("sha256", getActionTokenSecret())
    .update(rawToken)
    .digest("hex");
}

export function generateActionTokenPair() {
  const rawApproveToken = crypto.randomBytes(32).toString("base64url");
  const rawRejectToken = crypto.randomBytes(32).toString("base64url");
  const approveTokenHash = hashActionToken(rawApproveToken);
  const rejectTokenHash = hashActionToken(rawRejectToken);
  const ttlHours = getApprovalTokenTtlHours();
  const tokenExpiresAt = new Date(Date.now() + ttlHours * 60 * 60 * 1000);

  return {
    rawApproveToken,
    rawRejectToken,
    approveTokenHash,
    rejectTokenHash,
    tokenExpiresAt,
  };
}
