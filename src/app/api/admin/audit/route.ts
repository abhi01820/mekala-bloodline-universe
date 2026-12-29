import { NextResponse } from "next/server";
import { readStore } from "@/lib/store";
import { getAdminSession } from "@/lib/auth";
import { serializeAuditLog } from "@/lib/serializers";

export const dynamic = "force-dynamic";

export async function GET() {
  const session = await getAdminSession();
  if (!session) {
    return NextResponse.json({ error: "Admin authentication required." }, { status: 401 });
  }

  try {
    const store = await readStore();
    const sorted = [...store.auditLogs]
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, 250);

    return NextResponse.json({ logs: sorted.map(serializeAuditLog) });
  } catch (error) {
    console.error("GET /api/admin/audit error:", error);
    return NextResponse.json({ error: "Unable to load audit history." }, { status: 500 });
  }
}
