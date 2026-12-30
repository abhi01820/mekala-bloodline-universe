import { NextResponse } from "next/server";
import {
  getUploadedPhotoFromRedis,
  isRedisConfigured,
  isValidPhotoId,
} from "@/lib/store";

export const dynamic = "force-dynamic";

const ALLOWED_IMAGE_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
]);

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    if (!isValidPhotoId(id)) {
      return NextResponse.json({ error: "Invalid photo ID." }, { status: 400 });
    }

    if (!isRedisConfigured()) {
      return NextResponse.json({ error: "Photo storage is not configured." }, { status: 503 });
    }

    const photo = await getUploadedPhotoFromRedis(id);
    if (!photo || !ALLOWED_IMAGE_TYPES.has(photo.contentType)) {
      return NextResponse.json({ error: "Photo not found." }, { status: 404 });
    }

    return new NextResponse(new Uint8Array(photo.buffer), {
      status: 200,
      headers: {
        "Content-Type": photo.contentType,
        "Content-Length": String(photo.buffer.length),
        "Cache-Control": "public, max-age=31536000, immutable",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    console.error("GET /api/uploads/[id] error:", error);
    return NextResponse.json({ error: "Unable to load photo." }, { status: 500 });
  }
}
