"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requirePermission } from "@/lib/auth";
import { getKeywordDataConfig, saveKeywordDataConfig } from "@/lib/keyword-data-config";
import { cleanKeywordConfig, dataforseoReady, dataforseoSaved } from "@/lib/keyword-data-math";
import { dataforseoBalance } from "@/lib/integrations/dataforseo";

function done(msg: { ok?: string; error?: string }): never {
  const p = new URLSearchParams({ tab: "connections" });
  if (msg.ok) p.set("ok", msg.ok);
  if (msg.error) p.set("error", msg.error.slice(0, 300));
  revalidatePath("/settings");
  revalidatePath("/seo/rankings");
  redirect(`/settings?${p}#settings-keyword-data`);
}
const f = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();
// DataForSEO errors never contain the password, but the login (an email) is masked anyway.
const safe = (e: unknown, login: string) => { const m = e instanceof Error ? e.message : "DataForSEO could not be reached."; return login ? m.split(login).join("***") : m; };

export async function saveKeywordData(fd: FormData) {
  await requirePermission("manage_settings");
  const prev = await getKeywordDataConfig();
  const login = f(fd, "dataforseoLogin");
  const next = cleanKeywordConfig({
    plannerCustomerId: f(fd, "plannerCustomerId"), locationCode: f(fd, "locationCode"), languageCode: f(fd, "languageCode"),
    dataforseoLogin: login,
    // Blank password keeps the saved one, unless the login was cleared.
    dataforseoPassword: login ? f(fd, "dataforseoPassword") || prev.dataforseoPassword : "",
    dataforseoOn: f(fd, "dataforseoOn"),
    monthlyCapUsd: f(fd, "monthlyCapUsd"), depth: f(fd, "depth"), device: f(fd, "device"),
    clientCapUsd: f(fd, "clientCapUsd"), otherEveryDays: f(fd, "otherEveryDays"),
  });
  let msg: { ok?: string; error?: string };
  try {
    if (f(fd, "plannerCustomerId") && next.plannerCustomerId.length !== 10) throw new Error("A Google Ads account ID has 10 digits, e.g. 123-456-7890.");
    let extra = "";
    if (dataforseoReady(next) && (next.dataforseoLogin !== prev.dataforseoLogin || next.dataforseoPassword !== prev.dataforseoPassword)) {
      const balance = await dataforseoBalance({ login: next.dataforseoLogin, password: next.dataforseoPassword });
      extra = ` DataForSEO connected, balance $${balance.toFixed(2)}.`;
    }
    await saveKeywordDataConfig(next);
    msg = { ok: `Keyword data settings saved.${extra}${dataforseoSaved(next) && !next.dataforseoOn ? " DataForSEO is off: the Hub uses only free sources." : ""}` };
  } catch (e) { msg = { error: safe(e, next.dataforseoLogin) }; }
  done(msg);
}

export async function testDataforseo() {
  await requirePermission("manage_settings");
  const c = await getKeywordDataConfig();
  let msg: { ok?: string; error?: string };
  try {
    if (!dataforseoSaved(c)) throw new Error("Save the DataForSEO API login and password first.");
    msg = { ok: `DataForSEO works. Balance $${(await dataforseoBalance({ login: c.dataforseoLogin, password: c.dataforseoPassword })).toFixed(2)}.` };
  } catch (e) { msg = { error: safe(e, c.dataforseoLogin) }; }
  done(msg);
}

export async function removeDataforseo() {
  await requirePermission("manage_settings");
  await saveKeywordDataConfig({ ...(await getKeywordDataConfig()), dataforseoLogin: "", dataforseoPassword: "" });
  done({ ok: "DataForSEO removed. Live position checks stop; saved history is kept." });
}
