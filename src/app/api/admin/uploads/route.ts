import { randomUUID } from "crypto";
import { mkdir, writeFile } from "fs/promises";
import path from "path";
import { NextResponse } from "next/server";
import {
  createSignedImageUploadSlot,
  isSupabaseStorageEnabled,
  uploadImage,
} from "@/lib/supabase/storage";
import { requireAdmin } from "@/lib/requireAdmin";
import { isValidWaschbaerSlug } from "@/lib/waschbaerSlug";

const MAX_BYTES = 8 * 1024 * 1024;
const ALLOWED_TYPES = new Set(["image/jpeg", "image/png", "image/webp", "image/gif"]);
const ALLOWED_FOLDERS = new Set(["paten-updates", "waschbaeren"]);

function resolveMimeType(file: File): string | null {
  if (file.type && ALLOWED_TYPES.has(file.type)) {
    return file.type;
  }

  const ext = file.name.split(".").pop()?.toLowerCase();
  const byExt: Record<string, string> = {
    jpg: "image/jpeg",
    jpeg: "image/jpeg",
    png: "image/png",
    webp: "image/webp",
    gif: "image/gif",
  };

  return ext ? byExt[ext] ?? null : null;
}

function resolveFolder(value: unknown): "paten-updates" | "waschbaeren" | null {
  const folder = typeof value === "string" && value.trim() ? value.trim() : "paten-updates";
  if (!ALLOWED_FOLDERS.has(folder)) return null;
  return folder as "paten-updates" | "waschbaeren";
}

function resolveSubfolder(folder: "paten-updates" | "waschbaeren", value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const subfolder = value.trim();
  if (!subfolder) return undefined;
  if (folder !== "waschbaeren") return undefined;
  if (!isValidWaschbaerSlug(subfolder)) return undefined;
  return subfolder;
}

async function handleSignedUpload(request: Request) {
  if (!isSupabaseStorageEnabled()) {
    return NextResponse.json(
      { error: "Direkter Upload ist lokal nicht aktiv." },
      { status: 503 }
    );
  }

  let body: {
    folder?: string;
    subfolder?: string;
    contentType?: string;
    sizeBytes?: number;
  };

  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: "Ungültige Anfrage." }, { status: 400 });
  }

  const folder = resolveFolder(body.folder);
  if (!folder) {
    return NextResponse.json({ error: "Ungültiger Upload-Ordner." }, { status: 400 });
  }

  const subfolder = resolveSubfolder(folder, body.subfolder);
  if (folder === "waschbaeren" && body.subfolder && !subfolder) {
    return NextResponse.json({ error: "Ungültiges URL-Kürzel." }, { status: 400 });
  }

  const contentType = body.contentType?.trim() ?? "";
  const sizeBytes = typeof body.sizeBytes === "number" ? body.sizeBytes : 0;

  try {
    const slot = await createSignedImageUploadSlot(folder, contentType, sizeBytes, subfolder);
    if ("error" in slot) {
      return NextResponse.json({ error: slot.error }, { status: 400 });
    }
    return NextResponse.json(slot);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Upload-Vorbereitung fehlgeschlagen.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const authError = await requireAdmin();
  if (authError) return authError;

  const contentType = request.headers.get("content-type") ?? "";
  if (contentType.includes("application/json")) {
    return handleSignedUpload(request);
  }

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return NextResponse.json(
      { error: "Das Foto konnte nicht gelesen werden. Bitte ein kleineres Bild wählen." },
      { status: 400 }
    );
  }

  const file = formData.get("file");

  if (!(file instanceof File)) {
    return NextResponse.json({ error: "Keine Datei übermittelt." }, { status: 400 });
  }

  const mime = resolveMimeType(file);
  if (!mime) {
    return NextResponse.json(
      { error: "Nur JPG, PNG, WebP oder GIF erlaubt." },
      { status: 400 }
    );
  }

  if (file.size > MAX_BYTES) {
    return NextResponse.json({ error: "Datei ist zu groß (max. 8 MB)." }, { status: 400 });
  }

  const folder = resolveFolder(formData.get("folder"));
  if (!folder) {
    return NextResponse.json({ error: "Ungültiger Upload-Ordner." }, { status: 400 });
  }

  const rawSubfolder = formData.get("subfolder");
  const subfolder = resolveSubfolder(folder, rawSubfolder);
  if (folder === "waschbaeren" && typeof rawSubfolder === "string" && rawSubfolder.trim() && !subfolder) {
    return NextResponse.json({ error: "Ungültiges URL-Kürzel." }, { status: 400 });
  }

  if (isSupabaseStorageEnabled()) {
    const result = await uploadImage(folder, file, subfolder, mime);
    if ("error" in result) {
      return NextResponse.json({ error: result.error }, { status: 400 });
    }
    if ("publicUrl" in result) {
      return NextResponse.json({ url: result.publicUrl });
    }
    return NextResponse.json({ error: "Upload fehlgeschlagen." }, { status: 500 });
  }

  const ext = mime.split("/")[1]?.replace("jpeg", "jpg") ?? "jpg";
  const filename = `${randomUUID()}.${ext}`;
  const uploadDir =
    folder === "waschbaeren" && subfolder
      ? path.join(process.cwd(), "public", folder, subfolder)
      : path.join(process.cwd(), "public", folder === "waschbaeren" ? "waschbaeren" : "paten-updates");
  await mkdir(uploadDir, { recursive: true });

  const buffer = Buffer.from(await file.arrayBuffer());
  await writeFile(path.join(uploadDir, filename), buffer);

  const url =
    folder === "waschbaeren" && subfolder
      ? `/${folder}/${subfolder}/${filename}`
      : folder === "waschbaeren"
        ? `/waschbaeren/${filename}`
        : `/paten-updates/${filename}`;

  return NextResponse.json({ url });
}
