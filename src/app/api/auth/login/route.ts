import crypto from "crypto";
import { NextResponse } from "next/server";
import { createId, mutateStore } from "@/lib/store";
import {
  createSessionToken,
  getSessionCookieOptions,
  hashPassword,
  verifyPassword,
} from "@/lib/auth";
import { getAdminEmail } from "@/lib/env";
import { loginSchema } from "@/lib/validation";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => null);
    const parsed = loginSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid credentials." },
        { status: 400 }
      );
    }

    const password = parsed.data.password;
    const envAdminEmail = getAdminEmail();
    const envAdminPassword = process.env.ADMIN_PASSWORD?.trim() || "";
    const envPasswordConfigured =
      Boolean(envAdminPassword) && !envAdminPassword.includes("REPLACE_WITH_YOUR");

    const matchedUser = await mutateStore(async (store) => {
      let user = store.adminUsers.find(
        (u) => u.email.toLowerCase() === envAdminEmail && u.role === "ADMIN"
      );

      // Keep admin account synced automatically with .env (no seed script required)
      if (envPasswordConfigured) {
        const expectedHash = crypto.createHash("sha256").update(envAdminPassword).digest();
        const providedHash = crypto.createHash("sha256").update(password).digest();
        if (crypto.timingSafeEqual(expectedHash, providedHash)) {
          const now = new Date().toISOString();
          const newHash = await hashPassword(envAdminPassword);
          if (!user) {
            user = {
              id: createId("admin"),
              email: envAdminEmail,
              name: process.env.ADMIN_NAME?.trim() || "Mekala Abhilash",
              passwordHash: newHash,
              role: "ADMIN",
              createdAt: now,
              updatedAt: now,
            };
            store.adminUsers.push(user);
          } else {
            user.passwordHash = newHash;
            user.updatedAt = now;
          }
          return { save: true, result: user };
        }
        return { save: false, result: null };
      }

      if (!user) {
        user = store.adminUsers.find((u) => u.role === "ADMIN");
      }
      if (!user) {
        return { save: false, result: null };
      }

      const valid = await verifyPassword(password, user.passwordHash);
      return { save: false, result: valid ? user : null };
    });

    if (!matchedUser) {
      return NextResponse.json({ error: "Invalid password." }, { status: 401 });
    }

    const token = await createSessionToken({
      userId: matchedUser.id,
      email: matchedUser.email,
      name: matchedUser.name,
      role: matchedUser.role,
    });

    const response = NextResponse.json({
      user: {
        id: matchedUser.id,
        name: matchedUser.name,
        role: matchedUser.role,
      },
    });
    response.cookies.set({ ...getSessionCookieOptions(), value: token });
    return response;
  } catch (error) {
    console.error("POST /api/auth/login error:", error);
    return NextResponse.json({ error: "Unable to sign in right now." }, { status: 500 });
  }
}
