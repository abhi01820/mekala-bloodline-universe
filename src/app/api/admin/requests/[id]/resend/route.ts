import { NextResponse } from "next/server";
import { mutateStore, type PendingChangeRecord } from "@/lib/store";
import { generateActionTokenPair, getAdminSession } from "@/lib/auth";
import { sendApprovalNotificationEmail } from "@/lib/email";

export const dynamic = "force-dynamic";

export async function POST(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const session = await getAdminSession();
  if (!session) {
    return NextResponse.json({ error: "Admin authentication required." }, { status: 401 });
  }

  try {
    const { id } = await context.params;
    const tokens = generateActionTokenPair();

    const updated = await mutateStore<{
      error?: string;
      status?: number;
      record?: PendingChangeRecord;
    }>((store) => {
      const record = store.pendingChanges.find((c) => c.id === id);
      if (!record) {
        return { save: false, result: { error: "Request not found.", status: 404 } };
      }
      if (record.status !== "PENDING") {
        return {
          save: false,
          result: { error: "Only pending requests can resend approval emails.", status: 400 },
        };
      }
      record.approveTokenHash = tokens.approveTokenHash;
      record.rejectTokenHash = tokens.rejectTokenHash;
      record.tokenExpiresAt = tokens.tokenExpiresAt.toISOString();
      record.updatedAt = new Date().toISOString();
      return { save: true, result: { record } };
    });

    if (!updated.record) {
      return NextResponse.json(
        { error: updated.error || "Failed to resend email." },
        { status: updated.status || 400 }
      );
    }

    const record = updated.record;
    const result = await sendApprovalNotificationEmail({
      requestId: record.id,
      requestType: record.requestType,
      submitterName: record.submitterName,
      submitterEmail: record.submitterEmail,
      submitterRelation: record.submitterRelation,
      submitterNote: record.submitterNote,
      affectedBranch: record.affectedBranch,
      diffSummary: record.diffSummary,
      duplicateWarnings: record.duplicateWarnings,
      rawApproveToken: tokens.rawApproveToken,
      rawRejectToken: tokens.rawRejectToken,
      expiresAt: tokens.tokenExpiresAt,
    });

    await mutateStore((store) => {
      const target = store.pendingChanges.find((c) => c.id === record.id);
      if (target) {
        target.emailStatus = result.status;
        target.emailError = result.error ?? null;
        target.emailSentAt = result.status === "SENT" ? new Date().toISOString() : null;
        target.updatedAt = new Date().toISOString();
      }
      return { result: null, save: Boolean(target) };
    });

    return NextResponse.json(result);
  } catch (error) {
    console.error("POST /api/admin/requests/[id]/resend error:", error);
    return NextResponse.json({ error: "Failed to resend email." }, { status: 500 });
  }
}
