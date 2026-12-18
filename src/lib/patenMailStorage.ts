import { randomUUID } from "crypto";
import { getSupabaseAdmin, UPLOADS_BUCKET } from "@/lib/supabase/admin";

export const PATEN_MAIL_TEMP_PREFIX = "paten-mail-temp";
export const MAX_PATEN_MAIL_PDF_BYTES = 25 * 1024 * 1024;
export const MAX_PATEN_MAIL_PDFS_TOTAL_BYTES = 60 * 1024 * 1024;

/** Nur Zeichen, die Supabase Storage als Key akzeptiert. Namen gehören nicht in den Pfad. */
function storageObjectName(): string {
  return `${randomUUID()}.pdf`;
}

export function isPatenMailStoragePathForPate(storagePath: string, pateId: string): boolean {
  const prefix = `${PATEN_MAIL_TEMP_PREFIX}/${pateId}/`;
  return storagePath.startsWith(prefix) && !storagePath.includes("..");
}

export async function uploadPatenMailPdfBuffer(
  pateId: string,
  _filename: string,
  buffer: Buffer
): Promise<{ storagePath: string } | { error: string }> {
  if (buffer.length === 0) {
    return { error: "PDF-Anhang ist leer." };
  }
  if (buffer.length > MAX_PATEN_MAIL_PDF_BYTES) {
    return {
      error: `PDF ist zu groß (max. ${Math.round(MAX_PATEN_MAIL_PDF_BYTES / 1024 / 1024)} MB pro Datei).`,
    };
  }
  if (buffer.subarray(0, 4).toString("utf8") !== "%PDF") {
    return { error: "Die Datei ist keine gültige PDF." };
  }

  const storagePath = `${PATEN_MAIL_TEMP_PREFIX}/${pateId}/${storageObjectName()}`;
  const supabase = getSupabaseAdmin();
  const { error } = await supabase.storage.from(UPLOADS_BUCKET).upload(storagePath, buffer, {
    contentType: "application/pdf",
    upsert: false,
  });

  if (error) {
    return { error: error.message };
  }

  return { storagePath };
}

export async function createPatenMailPdfUploadSlot(
  pateId: string,
  _filename: string
): Promise<
  | { storagePath: string; signedUrl: string; token: string }
  | { error: string }
> {
  const storagePath = `${PATEN_MAIL_TEMP_PREFIX}/${pateId}/${storageObjectName()}`;
  const supabase = getSupabaseAdmin();
  const { data, error } = await supabase.storage
    .from(UPLOADS_BUCKET)
    .createSignedUploadUrl(storagePath);

  if (error || !data?.signedUrl) {
    return { error: error?.message ?? "Upload-Slot konnte nicht erstellt werden." };
  }

  return {
    storagePath,
    signedUrl: data.signedUrl,
    token: data.token,
  };
}

export async function downloadPatenMailPdf(
  storagePath: string
): Promise<{ buffer: Buffer } | { error: string }> {
  const supabase = getSupabaseAdmin();
  const { data, error } = await supabase.storage.from(UPLOADS_BUCKET).download(storagePath);

  if (error || !data) {
    return { error: error?.message ?? "PDF konnte nicht geladen werden." };
  }

  const buffer = Buffer.from(await data.arrayBuffer());
  if (buffer.length === 0) {
    return { error: "PDF-Anhang ist leer." };
  }

  return { buffer };
}

export async function removePatenMailPdfs(storagePaths: string[]): Promise<void> {
  if (storagePaths.length === 0) return;
  const supabase = getSupabaseAdmin();
  await supabase.storage.from(UPLOADS_BUCKET).remove(storagePaths);
}
