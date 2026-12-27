import { eq } from "drizzle-orm";
import QRCode from "qrcode";
import { getSession } from "@/lib/auth";
import { db, clients } from "@/lib/db";
import { clientReviewLink } from "@/lib/gbp";
import { profilePlaces } from "@/lib/gbp-profile";
import { posterHtml } from "@/lib/review-poster";
import { reviewLink } from "@/lib/review-rules";

/** A4 review poster for one branch: open in a tab and print. */
export async function GET(req: Request) {
  if (!(await getSession())) return new Response("Unauthorized", { status: 401 });
  const q = new URL(req.url).searchParams, id = q.get("client") ?? "", loc = q.get("loc"), lang = q.get("lang") === "hi" ? "hi" as const : "en" as const;
  const c = /^[0-9a-f-]{36}$/i.test(id) ? await db.query.clients.findFirst({ where: eq(clients.id, id) }) : null;
  if (!c) return new Response("Not found", { status: 404 });
  const places = await profilePlaces(c.id), place = loc ? places.find((p) => p.id === loc) : null, main = await clientReviewLink(c);
  // A branch without its own link must not send its customers to another branch's reviews.
  const link = loc ? (place ? reviewLink({ newReviewUri: place.newReviewUri, placeId: place.placeId }) : null) : main.link;
  if (!link) return new Response("This location has no review link yet.", { status: 404 });
  const qr = await QRCode.toString(link, { type: "svg", margin: 1, errorCorrectionLevel: "M" });
  const other = new URLSearchParams({ client: c.id, ...(loc ? { loc } : {}), lang: lang === "en" ? "hi" : "en" });
  return new Response(posterHtml({ business: place?.title ?? main.business, place: place && places.length > 1 ? place.short : null, qr, lang, otherLangHref: `/api/gbp-poster?${other}` }), { headers: { "Content-Type": "text/html; charset=utf-8" } });
}
