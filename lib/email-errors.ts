/** Turns raw SMTP errors into plain-English fixes. Pure: used by report sending and tests. */
export function friendlyEmailError(raw: string): string {
  if (/\b535\b|Invalid login|Authentication failed|EAUTH/i.test(raw))
    return "The email login was refused (wrong username or password). In Settings → Email, check the SMTP username and password. For Gmail or Google Workspace, use a 16-character App Password, not your normal password.";
  if (/ECONNREFUSED|ETIMEDOUT|ENOTFOUND|ESOCKET/i.test(raw))
    return "Couldn't reach the email server. In Settings → Email, check the SMTP host and port (Gmail: smtp.gmail.com, port 465 or 587).";
  return raw;
}
