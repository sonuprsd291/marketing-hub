/**
 * Merchant Center developer registration: Google's Merchant API only answers once the Hub's Google Cloud project
 * is registered with a Merchant Center account (accounts.developerRegistration.registerGcp, Admin access needed).
 * Pure (no server imports) so scripts/test-merchant-registration.mjs can import it.
 */

export const NOT_REGISTERED_TEXT = "The Hub isn't registered with Merchant Center yet (Google needs this once). Register it in a client's setup → Leads & listings → Google Merchant Center.";

/** Google's "GCP project … is not registered with the merchant account" error, raw or already explained. */
export const isNotRegistered = (message: string) => /not registered with the merchant account|isn't registered with Merchant Center|is not registered/i.test(message);

/** The Cloud project Google names in that error, to show which project needs registering. */
export function gcpProject(message: string): { id: string; number: string } | null {
  const m = /GCP project with id ([a-z][a-z0-9-]{4,62}) and number (\d{6,20})/i.exec(message);
  return m ? { id: m[1], number: m[2] } : null;
}

/** Plain-English version of a Merchant API error; unrelated errors pass through unchanged. */
export function explainMerchantError(message: string): string {
  if (!isNotRegistered(message) || /isn't registered with Merchant Center/.test(message)) return message;
  const p = gcpProject(message);
  return `${NOT_REGISTERED_TEXT}${p ? ` (Google Cloud project ${p.id}, number ${p.number}.)` : ""}`;
}

/** A Merchant Center account ID from what someone pastes: the number, "accounts/123", or a Merchant Center address with a=123. */
export function parseMerchantId(input: string): string | null {
  const s = input.trim();
  const m = /^(?:accounts\/)?(\d{4,20})$/.exec(s) ?? /[?&#]a=(\d{4,20})(?:\D|$)/.exec(s);
  return m ? m[1] : null;
}

/** registerGcp's 409 "already registered": the project is already registered with that account, so treat it as done. */
export function isAlreadyRegistered(status: number | undefined, message: string): boolean {
  return status === 409 || /\[merchant\] 409:|ALREADY_EXISTS|already (been )?registered/i.test(message);
}

/** What went wrong with registerGcp, in plain words. */
export function registerProblem(message: string): string {
  if (/verified website|website.{0,40}verif|verif.{0,40}website/i.test(message)) return "That Merchant Center account doesn't have a verified website yet. Verify it in Merchant Center (Settings → Business info → Website), then register again.";
  if (/test account/i.test(message)) return "Google doesn't allow registering a test Merchant Center account. Use a live account.";
  if (/sub-?account|advanced account|directly added|parent/i.test(message)) return "Register with an account where the agency's Google login is added directly as a user, not only through an advanced (parent) account.";
  if (/\b403\b|PERMISSION_DENIED|admin|access rights|not authori[sz]ed/i.test(message)) return "The agency's Google login needs Admin access to that Merchant Center account. Ask the client to add it in Merchant Center → Settings → People and access, then try again.";
  if (/\b404\b|NOT_FOUND|not found/i.test(message)) return "Google couldn't find that Merchant Center account. Check the account ID.";
  if (/insufficient|scope/i.test(message)) return "The Google sign-in doesn't include Merchant Center. Reconnect Google in Settings → Connections and tick every permission, then try again.";
  return `Google said: ${message.slice(0, 240)}`;
}

/** Status line for the registration panel. */
export function registrationStatus(registeredWith: string | null | undefined): string {
  if (registeredWith === undefined) return "Couldn't check the registration with Google right now.";
  if (!registeredWith) return "Not registered yet.";
  return `Registered with Merchant Center account ${registeredWith.replace(/^accounts\//, "")}.`;
}
