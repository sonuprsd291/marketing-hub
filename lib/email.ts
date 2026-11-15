import nodemailer from "nodemailer";
import { isConfigured } from "./settings";

let transporter: ReturnType<typeof nodemailer.createTransport> | null = null;

export async function sendEmail(opts: { to: string | string[]; subject: string; html: string; text?: string }) {
  if (!isConfigured.smtp()) throw new Error("Email is not configured (set SMTP_* env vars)");
  transporter ??= nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT || 587),
    secure: Number(process.env.SMTP_PORT) === 465,
    auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
  });
  await transporter.sendMail({
    from: process.env.SMTP_FROM || process.env.SMTP_USER,
    to: opts.to,
    subject: opts.subject,
    html: opts.html,
    text: opts.text,
  });
}

export const parseEmails = (s: string | null | undefined) =>
  (s ?? "")
    .split(/[,;\s]+/)
    .map((e) => e.trim())
    .filter((e) => /.+@.+\..+/.test(e));
