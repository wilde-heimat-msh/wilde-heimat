import { ImapFlow } from "imapflow";
import MailComposer from "nodemailer/lib/mail-composer";

type SentAttachment = {
  filename: string;
  content: Buffer;
  contentType: string;
};

function imapHost(): string | null {
  const explicit = process.env.IMAP_HOST?.trim();
  if (explicit) return explicit;

  const smtpHost = process.env.SMTP_HOST?.trim() ?? "";
  if (/^smtp\./i.test(smtpHost)) return smtpHost.replace(/^smtp\./i, "imap.");
  if (smtpHost) return smtpHost;
  return null;
}

function sentFolderPath(mailboxes: { path: string; name: string; specialUse?: string }[]): string | null {
  const marked = mailboxes.find((box) => box.specialUse === "\\Sent");
  if (marked) return marked.path;

  const byName = mailboxes.find((box) => {
    const name = box.name.toLowerCase();
    return name === "gesendet" || name === "sent" || name === "sent items" || name === "sent messages";
  });
  return byName?.path ?? null;
}

async function rawMessage(mail: {
  from: string;
  to: string;
  replyTo?: string;
  subject: string;
  text: string;
  html: string;
  attachments: SentAttachment[];
}): Promise<Buffer> {
  const composer = new MailComposer({
    from: mail.from,
    to: mail.to,
    replyTo: mail.replyTo,
    subject: mail.subject,
    text: mail.text,
    html: mail.html,
    date: new Date(),
    attachments: mail.attachments.map((file) => ({
      filename: file.filename,
      content: file.content,
      contentType: file.contentType,
    })),
  });

  return composer.compile().build();
}

/** Legt die verschickte Mail in den IMAP-Ordner Gesendet. Der Versand selbst bleibt davon unberührt. */
export async function saveMailToSentFolder(mail: {
  from: string;
  to: string;
  replyTo?: string;
  subject: string;
  text: string;
  html: string;
  attachments: SentAttachment[];
}): Promise<boolean> {
  const host = imapHost();
  const user = process.env.SMTP_USER?.trim();
  const pass = process.env.SMTP_PASS?.trim();
  if (!host || !user || !pass) return false;

  const port = Number(process.env.IMAP_PORT?.trim() || "993");
  const secure = process.env.IMAP_SECURE !== "false" && port !== 143;
  const client = new ImapFlow({
    host,
    port,
    secure,
    auth: { user, pass },
    logger: false,
    connectionTimeout: 15000,
    greetingTimeout: 15000,
    socketTimeout: 30000,
  });

  try {
    const message = await rawMessage(mail);
    await client.connect();
    const mailboxes = await client.list();
    const path = sentFolderPath(mailboxes);
    if (!path) return false;
    const appended = await client.append(path, message, ["\\Seen"]);
    return Boolean(appended);
  } catch (error) {
    console.error(
      "Gesendet-Ordner:",
      error instanceof Error ? error.message : "Kopie konnte nicht abgelegt werden."
    );
    return false;
  } finally {
    try {
      await client.logout();
    } catch {
      client.close();
    }
  }
}
