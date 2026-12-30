import { NextResponse } from "next/server";
import { getStorageStatus, readStore } from "@/lib/store";
import { getAdminSession } from "@/lib/auth";
import { getGmailConfig } from "@/lib/env";
import { serializePendingChange } from "@/lib/serializers";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const session = await getAdminSession();
  if (!session) {
    return NextResponse.json({ error: "Admin authentication required." }, { status: 401 });
  }

  try {
    const { searchParams } = new URL(request.url);
    const statusParam = (searchParams.get("status") || "ALL").toUpperCase();
    const validStatuses = new Set(["PENDING", "APPROVED", "REJECTED"]);

    const store = await readStore();
    const filtered = validStatuses.has(statusParam)
      ? store.pendingChanges.filter((c) => c.status === statusParam)
      : store.pendingChanges;

    const sorted = [...filtered]
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, 200);

    const pendingCount = store.pendingChanges.filter((c) => c.status === "PENDING").length;
    const approvedCount = store.pendingChanges.filter((c) => c.status === "APPROVED").length;
    const rejectedCount = store.pendingChanges.filter((c) => c.status === "REJECTED").length;
    const gmail = getGmailConfig();

    return NextResponse.json({
      requests: sorted.map(serializePendingChange),
      counts: {
        pending: pendingCount,
        approved: approvedCount,
        rejected: rejectedCount,
        totalPeople: store.people.length,
        totalRelationships: store.relationships.length,
      },
      emailConfig: {
        configured: gmail.configured,
      },
      storageStatus: getStorageStatus(),
    });
  } catch (error) {
    console.error("GET /api/admin/requests error:", error);
    return NextResponse.json({ error: "Unable to load requests." }, { status: 500 });
  }
}
