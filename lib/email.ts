import nodemailer from "nodemailer";
import { getEmailConfig, emailReady } from "./service-config";

async function configuredTransport() {
  const config = await getEmailConfig();
  if (!emailReady(config)) throw new Error("Email is not configured. Add your email delivery details in Settings.");
  // Build from the current settings so saving a new password or host takes effect immediately.
  const transporter = nodemailer.createTransport({
    host: config.host,
    port: config.port,
    secure: config.port === 465,
    auth: { user: config.user, pass: config.password },
    connectionTimeout: 15000,
    greetingTimeout: 15000,
    socketTimeout: 30000,
  });
  return { config, transporter };
}

export async function verifyEmailConnection() {
  const { transporter } = await configuredTransport();
  try {
    await transporter.verify();
  } finally {
    transporter.close();
  }
}

export async function sendEmail(opts: { to: string | string[]; subject: string; html: string; text?: string }) {
  const { config, transporter } = await configuredTransport();
  try {
    await transporter.sendMail({ from: config.from, ...opts });
  } finally {
    transporter.close();
  }
}

export const parseEmails = (s: string | null | undefined) =>
  (s ?? "")
    .split(/[,;\s]+/)
    .map((e) => e.trim())
    .filter((e) => /.+@.+\..+/.test(e));
