"use client";
import { ADDON_EXTENSIONS, MAX_ADDON_BYTES } from "@/lib/addon-rules";

/** File picker that stops an oversized file before it is sent (the server would drop the whole form without a clear message). */
export function AddonFileInput() {
  return <input type="file" name="file" required accept={ADDON_EXTENSIONS.join(",")} className="input" onChange={(e) => {
    e.target.setCustomValidity((e.target.files?.[0]?.size ?? 0) > MAX_ADDON_BYTES ? "The file is larger than 9 MB. Use a smaller file." : "");
    e.target.reportValidity();
  }} />;
}
