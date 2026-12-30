import { NextResponse } from "next/server";
import { readStore } from "@/lib/store";
import { buildTreeResponse } from "@/lib/tree";
import { serializePerson, serializeRelationship } from "@/lib/serializers";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    // Only approved live arrays are read — pendingChanges is NEVER exposed publicly.
    const store = await readStore();
    const people = [...store.people]
      .sort((a, b) => {
        if (a.isRootAncestor !== b.isRootAncestor) return a.isRootAncestor ? -1 : 1;
        if ((a.rootOrder ?? 99) !== (b.rootOrder ?? 99)) {
          return (a.rootOrder ?? 99) - (b.rootOrder ?? 99);
        }
        if ((a.birthYear ?? 9999) !== (b.birthYear ?? 9999)) {
          return (a.birthYear ?? 9999) - (b.birthYear ?? 9999);
        }
        return a.displayName.localeCompare(b.displayName);
      })
      .map(serializePerson);

    const relationships = store.relationships.map(serializeRelationship);
    const tree = buildTreeResponse(people, relationships);

    return NextResponse.json(tree, {
      headers: {
        "Cache-Control": "no-store, no-cache, must-revalidate, proxy-revalidate",
        Pragma: "no-cache",
        Expires: "0",
      },
    });
  } catch (error) {
    console.error("GET /api/tree error:", error);
    return NextResponse.json(
      { error: "Unable to load the family tree data." },
      { status: 500 }
    );
  }
}
