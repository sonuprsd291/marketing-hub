import { assetLinks } from "@/lib/android-app";

/** Android reads this to confirm the Marketing Hub app belongs to this site; without it the app shows an address bar. */
export const GET = () => Response.json(assetLinks(), { headers: { "Cache-Control": "public, max-age=3600" } });
