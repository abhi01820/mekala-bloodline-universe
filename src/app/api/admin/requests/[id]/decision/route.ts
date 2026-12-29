import { NextResponse } from "next/server";
import { getAdminSession } from "@/lib/auth";
import { processPendingDecision } from "@/lib/applyChange";
import { decisionSchema } from "@/lib/validation";

export const dynamic = "force-dynamic";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const session = await getAdminSession();
  if (!session) {
    return NextResponse.json({ error: "Admin authentication required." }, { status: 401 });
  }

  const { id } = await context.params;
  const body = await request.json().catch(() => null);
  const parsed = decisionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid decision payload." },
      { status: 400 }
    );
  }

  const result = await processPendingDecision({
    pendingChangeId: id,
    decision: parsed.data.decision,
    actorEmail: session.email,
    actorType: "ADMIN_DASHBOARD",
    adminUserId: session.userId,
    reviewerNote: parsed.data.reviewerNote,
  });

  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: result.status });
  }

  return NextResponse.json(result);
}
