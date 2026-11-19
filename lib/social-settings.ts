import "server-only";
import { getSetting, setSetting } from "./settings";
import { parseBanned } from "./social-check";

export const socialAutoKey = (id: string) => `social_auto:${id}`;
export const socialBannedKey = (id: string) => `social_banned:${id}`;
export const socialAutoOn = async (id: string) => (await getSetting(socialAutoKey(id))) === "1";
export const socialBanned = async (id: string) => parseBanned(await getSetting(socialBannedKey(id)));
export { setSetting };
