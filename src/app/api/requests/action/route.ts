import { NextResponse } from "next/server";
import { z } from "zod";
import { readStore } from "@/lib/store";
import { hashActionToken } from "@/lib/auth";
import { getAdminEmail } from "@/lib/env";
import { processPendingDecision } from "@/lib/applyChange";
import { serializePendingChange } from "@/lib/serializers";

export const dynamic = "force-dynamic";

const confirmActionSchema = z.object({
  token: z.string().min(20),
  decision: z.enum(["APPROVE", "REJECT"]),
  reviewerNote: z
    .string()
    .trim()
    .max(1000)
    .optional()
    .nullable()
    .transform((v) => (v && v.length > 0 ? v : null)),
});

async function findRequestByToken(rawToken: string, decision: "APPROVE" | "REJECT") {
  const tokenHash = hashActionToken(rawToken);
  const store = await readStore();
  return (
    store.pendingChanges.find((c) =>
      decision === "APPROVE"
        ? c.approveTokenHash === tokenHash
        : c.rejectTokenHash === tokenHash
    ) ?? null
  );
}

/**
 * GET only previews the pending request — it NEVER modifies data,
 * protecting against email link scanners/prefetchers auto-approving changes.
 */
export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const token = searchParams.get("token") || "";
    const decisionParam = (searchParams.get("decision") || "").toUpperCase();

    if (!token || (decisionParam !== "APPROVE" && decisionParam !== "REJECT")) {
      return NextResponse.json({ error: "Invalid approval link." }, { status: 400 });
    }

    const record = await findRequestByToken(token, decisionParam);
    if (!record) {
      return NextResponse.json(
        { error: "This approval link is invalid, expired, or has already been used." },
        { status: 404 }
      );
    }

    if (record.status !== "PENDING") {
      return NextResponse.json(
        { error: `This request has already been ${record.status.toLowerCase()}.` },
        { status: 409 }
      );
    }

    if (record.tokenExpiresAt && new Date(record.tokenExpiresAt).getTime() < Date.now()) {
      return NextResponse.json(
        { error: "This approval link has expired. Please review the request from the Admin Dashboard." },
        { status: 410 }
      );
    }

    return NextResponse.json({
      decision: decisionParam,
      request: serializePendingChange(record),
      expiresAt: record.tokenExpiresAt,
    });
  } catch (error) {
    console.error("GET /api/requests/action error:", error);
    return NextResponse.json({ error: "Unable to verify approval link." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => null);
    const parsed = confirmActionSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid approval request payload." }, { status: 400 });
    }

    const { token, decision, reviewerNote } = parsed.data;
    const record = await findRequestByToken(token, decision);
    if (!record) {
      return NextResponse.json(
        { error: "This approval link is invalid, expired, or has already been used." },
        { status: 404 }
      );
    }

    if (record.tokenExpiresAt && new Date(record.tokenExpiresAt).getTime() < Date.now()) {
      return NextResponse.json(
        { error: "This approval link has expired. Please approve or reject from the Admin Dashboard." },
        { status: 410 }
      );
    }

    const result = await processPendingDecision({
      pendingChangeId: record.id,
      decision,
      actorEmail: getAdminEmail(),
      actorType: "GMAIL_LINK",
      reviewerNote,
    });

    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: result.status });
    }

    return NextResponse.json({
      ok: true,
      decision: result.decision,
      summary: result.summary,
      appliedEntityId: result.appliedEntityId ?? null,
    });
  } catch (error) {
    console.error("POST /api/requests/action error:", error);
    return NextResponse.json({ error: "Unable to complete this action." }, { status: 500 });
  }
}
