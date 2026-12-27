const SERVER_SAFE_MAX_BYTES = Math.floor(3.5 * 1024 * 1024);
const TARGET_MAX_BYTES = Math.floor(3.2 * 1024 * 1024);
const ABSOLUTE_MAX_BYTES = 8 * 1024 * 1024;
const MAX_EDGE = 2048;

const HEIC_TYPES = new Set(["image/heic", "image/heif", "image/heic-sequence", "image/heif-sequence"]);
const DIRECT_TYPES = new Set(["image/jpeg", "image/png", "image/webp", "image/gif"]);

export type PreparedAdminImage = {
  file: File;
  width: number;
  height: number;
};

export type AdminImageUploadOptions = {
  folder?: "paten-updates" | "waschbaeren";
  subfolder?: string;
};

function extensionOf(name: string): string {
  return name.split(".").pop()?.toLowerCase() ?? "";
}

function isHeicFile(file: File): boolean {
  if (HEIC_TYPES.has(file.type.toLowerCase())) return true;
  const ext = extensionOf(file.name);
  return ext === "heic" || ext === "heif";
}

function guessMime(file: File): string {
  if (file.type) return file.type.toLowerCase();
  const ext = extensionOf(file.name);
  if (ext === "jpg" || ext === "jpeg") return "image/jpeg";
  if (ext === "png") return "image/png";
  if (ext === "webp") return "image/webp";
  if (ext === "gif") return "image/gif";
  if (ext === "heic") return "image/heic";
  if (ext === "heif") return "image/heif";
  return "";
}

async function readErrorMessage(res: Response, fallback: string): Promise<string> {
  const text = await res.text().catch(() => "");
  if (res.status === 413) {
    return "Das Foto ist zu groß für den Server. Bitte ein kleineres Bild wählen oder es erneut versuchen.";
  }
  if (!text) return `${fallback} (HTTP ${res.status}).`;
  try {
    const json = JSON.parse(text) as { error?: string; message?: string };
    if (json.error) return json.error;
    if (json.message) return json.message;
  } catch {
    /* Klartext von Vercel o. ä. */
  }
  if (text.includes("FUNCTION_PAYLOAD_TOO_LARGE") || text.includes("Request Entity Too Large")) {
    return "Das Foto ist zu groß für den Server. Bitte ein kleineres Bild wählen oder es erneut versuchen.";
  }
  return fallback;
}

function canvasToBlob(canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          reject(new Error("Bild konnte nicht umgewandelt werden."));
          return;
        }
        resolve(blob);
      },
      type,
      quality
    );
  });
}

async function loadBitmap(file: File): Promise<ImageBitmap> {
  try {
    return await createImageBitmap(file);
  } catch {
    const url = URL.createObjectURL(file);
    try {
      const image = await new Promise<HTMLImageElement>((resolve, reject) => {
        const img = new window.Image();
        img.onload = () => resolve(img);
        img.onerror = () => reject(new Error("Bild konnte nicht gelesen werden."));
        img.src = url;
      });
      return await createImageBitmap(image);
    } finally {
      URL.revokeObjectURL(url);
    }
  }
}

export async function prepareAdminImage(file: File): Promise<PreparedAdminImage> {
  const mime = guessMime(file);
  const heic = isHeicFile(file);

  if (!heic && mime && !DIRECT_TYPES.has(mime) && !mime.startsWith("image/")) {
    throw new Error("Nur Fotos (JPG, PNG, WebP, GIF oder HEIC) sind erlaubt.");
  }

  let bitmap: ImageBitmap;
  try {
    bitmap = await loadBitmap(file);
  } catch {
    if (heic) {
      throw new Error(
        "Dieses iPhone-Foto (HEIC) konnte nicht gelesen werden. Bitte in Safari hochladen oder als JPEG speichern."
      );
    }
    if (file.size > ABSOLUTE_MAX_BYTES) {
      throw new Error("Datei ist zu groß (max. 8 MB).");
    }
    return { file, width: 768, height: 1024 };
  }

  const width = bitmap.width;
  const height = bitmap.height;

  if (mime === "image/gif" && file.size <= SERVER_SAFE_MAX_BYTES) {
    bitmap.close();
    return { file, width, height };
  }

  const longest = Math.max(width, height);
  const needsResize = longest > MAX_EDGE;
  const needsConvert = heic || mime === "image/png" || mime === "image/webp" || !DIRECT_TYPES.has(mime);
  const needsShrink = file.size > TARGET_MAX_BYTES;

  if (!needsResize && !needsConvert && !needsShrink && mime === "image/jpeg") {
    bitmap.close();
    return { file, width, height };
  }

  const scale = needsResize ? MAX_EDGE / longest : 1;
  const targetWidth = Math.max(1, Math.round(width * scale));
  const targetHeight = Math.max(1, Math.round(height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = targetWidth;
  canvas.height = targetHeight;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    bitmap.close();
    throw new Error("Bild konnte nicht vorbereitet werden.");
  }
  ctx.drawImage(bitmap, 0, 0, targetWidth, targetHeight);
  bitmap.close();

  let quality = 0.86;
  let blob = await canvasToBlob(canvas, "image/jpeg", quality);
  while (blob.size > TARGET_MAX_BYTES && quality > 0.58) {
    quality -= 0.08;
    blob = await canvasToBlob(canvas, "image/jpeg", quality);
  }

  if (blob.size > ABSOLUTE_MAX_BYTES) {
    throw new Error("Datei ist zu groß (max. 8 MB).");
  }

  const baseName = file.name.replace(/\.[^.]+$/, "") || "foto";
  const prepared = new File([blob], `${baseName}.jpg`, { type: "image/jpeg" });
  return { file: prepared, width: targetWidth, height: targetHeight };
}

async function uploadViaServer(
  file: File,
  options: AdminImageUploadOptions
): Promise<string> {
  const formData = new FormData();
  formData.append("file", file);
  if (options.folder) formData.append("folder", options.folder);
  if (options.subfolder) formData.append("subfolder", options.subfolder);

  const res = await fetch("/api/admin/uploads", {
    method: "POST",
    body: formData,
    credentials: "same-origin",
  });

  if (!res.ok) {
    throw new Error(await readErrorMessage(res, "Upload fehlgeschlagen."));
  }

  const data = (await res.json()) as { url?: string; error?: string };
  if (!data.url) {
    throw new Error(data.error ?? "Upload fehlgeschlagen.");
  }
  return data.url;
}

async function uploadViaSignedUrl(
  file: File,
  options: AdminImageUploadOptions
): Promise<string | null> {
  const prepRes = await fetch("/api/admin/uploads", {
    method: "POST",
    credentials: "same-origin",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      folder: options.folder ?? "paten-updates",
      subfolder: options.subfolder,
      contentType: file.type || "image/jpeg",
      sizeBytes: file.size,
    }),
  });

  if (prepRes.status === 503) {
    return null;
  }

  if (!prepRes.ok) {
    throw new Error(await readErrorMessage(prepRes, "Upload konnte nicht vorbereitet werden."));
  }

  const prep = (await prepRes.json()) as {
    signedUrl?: string;
    publicUrl?: string;
    error?: string;
  };

  if (!prep.signedUrl || !prep.publicUrl) {
    throw new Error(prep.error ?? "Upload konnte nicht vorbereitet werden.");
  }

  const body = new FormData();
  body.append("cacheControl", "3600");
  body.append("", file);

  const uploadRes = await fetch(prep.signedUrl, {
    method: "PUT",
    body,
    headers: { "x-upsert": "false" },
  });

  if (!uploadRes.ok) {
    throw new Error(await readErrorMessage(uploadRes, "Upload fehlgeschlagen."));
  }

  return prep.publicUrl;
}

export async function uploadAdminImage(
  file: File,
  options: AdminImageUploadOptions = {}
): Promise<PreparedAdminImage & { url: string }> {
  const prepared = await prepareAdminImage(file);

  if (prepared.file.size <= SERVER_SAFE_MAX_BYTES) {
    const url = await uploadViaServer(prepared.file, options);
    return { ...prepared, url };
  }

  const signedUrl = await uploadViaSignedUrl(prepared.file, options);
  if (signedUrl) {
    return { ...prepared, url: signedUrl };
  }

  const url = await uploadViaServer(prepared.file, options);
  return { ...prepared, url };
}
