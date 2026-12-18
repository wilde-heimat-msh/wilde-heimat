export const PATEN_MAIL_INLINE_MAX_BYTES = 3 * 1024 * 1024;

export type PatenMailPdfBlob = {
  filename: string;
  blob: Blob;
};

export type PatenMailStorageAttachment = {
  storagePath: string;
  filename: string;
};

export async function uploadPatenMailPdf(
  pateId: string,
  file: PatenMailPdfBlob
): Promise<PatenMailStorageAttachment> {
  const form = new FormData();
  form.append("filename", file.filename);
  form.append("file", file.blob, file.filename);

  const res = await fetch(
    `/api/admin/paten/${encodeURIComponent(pateId)}/mail-attachments`,
    {
      method: "POST",
      credentials: "same-origin",
      body: form,
    }
  );

  const json = (await res.json().catch(() => ({}))) as {
    error?: string;
    storagePath?: string;
  };

  if (!res.ok || !json.storagePath) {
    throw new Error(json.error ?? "PDF konnte nicht hochgeladen werden.");
  }

  return {
    storagePath: json.storagePath,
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
