import crypto from "crypto";
import path from "path";
import { mkdir, writeFile } from "fs/promises";
import { NextResponse } from "next/server";
import {
  getStorageStatus,
  isRedisConfigured,
  saveUploadedPhotoToRedis,
} from "@/lib/store";

export const dynamic = "force-dynamic";

const MAX_LOCAL_BYTES = 2 * 1024 * 1024; // 2 MB for local disk
const MAX_REDIS_BYTES = 700 * 1024; // 700 KB binary (~933 KB base64 JSON, safely under 1 MB REST limit)

function detectImageFormat(buffer: Buffer): { ext: string; contentType: string } | null {
  if (buffer.length < 12) return null;
  // JPEG
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { ext: ".jpg", contentType: "image/jpeg" };
  }
  // PNG
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47
  ) {
    return { ext: ".png", contentType: "image/png" };
  }
  // WebP
  if (
    buffer.subarray(0, 4).toString("ascii") === "RIFF" &&
    buffer.subarray(8, 12).toString("ascii") === "WEBP"
  ) {
    return { ext: ".webp", contentType: "image/webp" };
  }
  // GIF
  if (
    buffer.subarray(0, 6).toString("ascii") === "GIF87a" ||
    buffer.subarray(0, 6).toString("ascii") === "GIF89a"
  ) {
    return { ext: ".gif", contentType: "image/gif" };
  }
  return null;
}

export async function POST(request: Request) {
  try {
    const formData = await request.formData();
    const file = formData.get("file");

    if (!(file instanceof File)) {
      return NextResponse.json(
        { error: "Please choose an image file to upload." },
        { status: 400 }
      );
    }

    if (file.size === 0 || file.size > MAX_LOCAL_BYTES) {
      return NextResponse.json(
        { error: "Image must be between 1 byte and 2 MB." },
        { status: 400 }
      );
    }

    const arrayBuffer = await file.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);
    const format = detectImageFormat(buffer);
    if (!format) {
      return NextResponse.json(
        { error: "Only JPEG, PNG, WebP, or GIF image files are allowed." },
        { status: 400 }
      );
    }

    const photoId = crypto.randomUUID();

    // Primary persistent path for serverless/cloud deployments: store each photo in its own Redis key
    if (isRedisConfigured()) {
      if (buffer.length > MAX_REDIS_BYTES) {
        return NextResponse.json(
          {
            error:
              "Image is still too large after compression (max 700 KB). Please pick a smaller image or paste an image URL.",
          },
          { status: 413 }
        );
      }
      await saveUploadedPhotoToRedis(photoId, format.contentType, buffer);
      return NextResponse.json({ url: `/api/uploads/${photoId}` }, { status: 201 });
    }

    // Refuse ephemeral writes on Vercel so users know right away instead of losing photos later
    const storage = getStorageStatus();
    if (!storage.persistent) {
      return NextResponse.json(
        {
          error:
            "Photo uploads need persistent storage on Vercel. Connect Upstash Redis in Vercel → Storage and redeploy (or paste an https:// image URL for now).",
        },
        { status: 503 }
      );
    }

    // Local development fallback: save inside public/uploads/
    const uploadDir = path.join(process.cwd(), "public", "uploads");
    await mkdir(uploadDir, { recursive: true });

    const filename = `${photoId}${format.ext}`;
    const fullPath = path.join(uploadDir, filename);
    await writeFile(fullPath, buffer);

    return NextResponse.json({ url: `/uploads/${filename}` }, { status: 201 });
  } catch (error) {
    const code = (error as NodeJS.ErrnoException)?.code;
    console.error("POST /api/uploads error:", error);
    if (code === "EROFS" || code === "EACCES" || code === "EPERM") {
      return NextResponse.json(
        {
          error:
            "Photo uploads need persistent storage on Vercel. Connect Upstash Redis in Vercel → Storage and redeploy (or paste an https:// image URL for now).",
        },
        { status: 503 }
      );
    }
    return NextResponse.json(
      { error: "Failed to save uploaded image. You can also paste an image URL." },
      { status: 500 }
    );
  }
}
