export const PATEN_MAIL_INLINE_MAX_BYTES = 3 * 1024 * 1024;

export type PatenMailPdfBlob = {
  filename: string;
  blob: Blob;
};

export type PatenMailStorageAttachment = {
  storagePath: string;
  filename: string;
};

const SERVER_UPLOAD_MAX_BYTES = 3.5 * 1024 * 1024;

async function readErrorMessage(res: Response, fallback: string): Promise<string> {
  const text = await res.text().catch(() => "");
  if (!text) return `${fallback} (HTTP ${res.status}).`;
  try {
    const json = JSON.parse(text) as { error?: string; message?: string };
    if (json.error) return json.error;
    if (json.message) return json.message;
  } catch {
    /* Klartext */
  }
  return text.slice(0, 240);
}

async function uploadViaServer(
  pateId: string,
  file: PatenMailPdfBlob
): Promise<PatenMailStorageAttachment> {
  const form = new FormData();
  form.append("filename", file.filename);
  form.append("file", new File([file.blob], "anhang.pdf", { type: "application/pdf" }));

  const res = await fetch(
    `/api/admin/paten/${encodeURIComponent(pateId)}/mail-attachments`,
    {
      method: "POST",
      credentials: "same-origin",
      body: form,
    }
  );

  if (!res.ok) {
    throw new Error(await readErrorMessage(res, "PDF konnte nicht hochgeladen werden"));
  }

  const json = (await res.json()) as { storagePath?: string; error?: string };
  if (!json.storagePath) {
    throw new Error(json.error ?? "PDF konnte nicht hochgeladen werden.");
  }

  return { storagePath: json.storagePath, filename: file.filename };
}

export async function uploadPatenMailPdf(
  pateId: string,
  file: PatenMailPdfBlob
): Promise<PatenMailStorageAttachment> {
  const prepRes = await fetch(
    `/api/admin/paten/${encodeURIComponent(pateId)}/mail-attachments`,
    {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        filename: "anhang.pdf",
        sizeBytes: file.blob.size,
      }),
    }
  );

  if (!prepRes.ok) {
    if (file.blob.size <= SERVER_UPLOAD_MAX_BYTES) {
      return uploadViaServer(pateId, file);
    }
    throw new Error(await readErrorMessage(prepRes, "PDF-Upload konnte nicht vorbereitet werden"));
  }

  const prep = (await prepRes.json()) as {
    error?: string;
    storagePath?: string;
    signedUrl?: string;
  };

  if (!prep.storagePath || !prep.signedUrl) {
    throw new Error(prep.error ?? "PDF-Upload konnte nicht vorbereitet werden.");
  }

  const body = new FormData();
  body.append("cacheControl", "3600");
  body.append("", new File([file.blob], "anhang.pdf", { type: "application/pdf" }));

  const uploadRes = await fetch(prep.signedUrl, {
    method: "PUT",
    body,
    headers: { "x-upsert": "false" },
  });

  if (!uploadRes.ok) {
    if (file.blob.size <= SERVER_UPLOAD_MAX_BYTES) {
      return uploadViaServer(pateId, file);
    }
    throw new Error(await readErrorMessage(uploadRes, "PDF konnte nicht hochgeladen werden"));
  }

  return {
    storagePath: prep.storagePath,
    filename: file.filename,
  };
}

export async function uploadPatenMailPdfs(
  pateId: string,
  files: PatenMailPdfBlob[]
): Promise<PatenMailStorageAttachment[]> {
  const uploaded: PatenMailStorageAttachment[] = [];
  for (const file of files) {
    uploaded.push(await uploadPatenMailPdf(pateId, file));
  }
  return uploaded;
}
