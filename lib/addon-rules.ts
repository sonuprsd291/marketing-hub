/** Checks for uploaded plugins and add-ons. Pure (no server imports) so scripts/test-addons.mjs can import it. */
export const ADDON_KINDS = { wordpress: "WordPress", shopify: "Shopify", browser: "Browser extension", script: "Script", other: "Other" } as const;
export type AddonKind = keyof typeof ADDON_KINDS;
/** Kept under the 10 MB server action limit, with room for the other form fields. */
export const MAX_ADDON_BYTES = 9 * 1024 * 1024;
export const ADDON_EXTENSIONS = [".zip", ".js", ".gs", ".txt", ".json"] as const;

/** A file name that is safe in a download header: plain letters, digits, dot, dash and underscore. */
export const safeFilename = (name: string) => {
  const ext = extensionOf(name), base = name.slice(0, name.length - ext.length);
  return (base.normalize("NFKD").replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^[-.]+|[-.]+$/g, "").slice(0, 80) || "addon") + ext;
};
export function extensionOf(name: string) { return ADDON_EXTENSIONS.find((e) => name.toLowerCase().endsWith(e)) ?? ""; }

/** Why this file can't be saved, in plain words, or null when it is fine. */
export function addonFileProblem(name: string, data: Uint8Array): string | null {
  if (!data.length) return "Choose a file first.";
  if (data.length > MAX_ADDON_BYTES) return "The file is larger than 9 MB. Use a smaller file.";
  const ext = extensionOf(name);
  if (!ext) return `Only ${ADDON_EXTENSIONS.join(", ")} files can be added.`;
  if (ext === ".zip" && !(data[0] === 0x50 && data[1] === 0x4b && data[2] === 3 && data[3] === 4)) return "This is not a working .zip file. Create the zip again and retry.";
  return null;
}
export const fileSize = (bytes: number) => (bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`);
