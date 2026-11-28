import { and, inArray, sql } from "drizzle-orm";
import { db, clients, metricsDaily, settings, siteConnections } from "@/lib/db";
import { historyKey, parseHistory } from "@/lib/data-history";
import { prettyDate, prettyRange, type Range } from "@/lib/dates";
import { SOURCE_LABEL, type Source } from "@/lib/metrics";
import { differenceInCalendarDays, parseISO } from "date-fns";

export async function DataCoverage({clientIds,range,sources}:{clientIds:string[];range:Range;sources?:Source[]}) {
  if(!clientIds.length)return null;
  const [list,rows,sites,history]=await Promise.all([
    db.select({id:clients.id,name:clients.name,gsc:clients.gscSiteUrl,ga4:clients.ga4PropertyId,meta:clients.metaAdAccountId,google_ads:clients.googleAdsCustomerId}).from(clients).where(inArray(clients.id,clientIds)),
    db.select({clientId:metricsDaily.clientId,source:metricsDaily.source,first:sql<string>`min(${metricsDaily.date})`,last:sql<string>`max(${metricsDaily.date})`,selected:sql<number>`count(distinct ${metricsDaily.date}) filter (where ${metricsDaily.date} between ${range.start} and ${range.end})::int`}).from(metricsDaily).where(and(inArray(metricsDaily.clientId,clientIds),sources?inArray(metricsDaily.source,sources):undefined)).groupBy(metricsDaily.clientId,metricsDaily.source),
    db.select({clientId:siteConnections.clientId,provider:siteConnections.provider,data:siteConnections.data,syncOrders:siteConnections.syncOrders,status:siteConnections.status}).from(siteConnections).where(inArray(siteConnections.clientId,clientIds)),
    db.select({key:settings.key,value:settings.value}).from(settings).where(inArray(settings.key,clientIds.flatMap(id=>Object.keys(SOURCE_LABEL).map(source=>historyKey(id,source))))),
  ]);
  const days=differenceInCalendarDays(parseISO(range.end),parseISO(range.start))+1;
  const entries=list.flatMap(c=>(Object.keys(SOURCE_LABEL) as Source[]).filter(source=>!sources||sources.includes(source)).flatMap(source=>{
    const row=rows.find(r=>r.clientId===c.id&&r.source===source);
    const site=sites.find(s=>s.clientId===c.id&&s.provider===(source==="shopify"?"shopify":"wordpress"));
    const connected=source==="shopify"?Boolean(site&&site.provider==="shopify"):source==="woocommerce"?Boolean(site?.provider==="wordpress"&&site.data.woocommerce):Boolean(c[source as "gsc"|"ga4"|"meta"|"google_ads"]);
    if(!connected&&!row)return [];
    const h=parseHistory(history.find(h=>h.key===historyKey(c.id,source))?.value);
    const store=source==="shopify"||source==="woocommerce"?site:undefined;
    const lastSync=h.lastSuccess??(typeof store?.data.lastSync==="string"?store.data.lastSync:undefined);
    const linked=h.linkedAt??(typeof store?.data.linkedAt==="string"?store.data.linkedAt:undefined);
    return [{client:c.name,source,label:SOURCE_LABEL[source],row,connected,lastSync,linked,error:h.status==="error"||store?.status==="error"}];
  }));
  // Only real problems get a warning: a failed sync, or a connected source with no data at all for these dates.
  // Partial days from normal reporting lag (Search Console is ~3 days behind) are not worth flagging.
  const problems=entries.filter(e=>e.connected&&(e.error||!(e.row?.selected))).map(e=>`${list.length>1?`${e.client} · `:""}${e.label}: ${e.error?"latest sync failed":"no data for these dates"}`);
  return <details className={`data-coverage ${problems.length?"has-problems":""}`}><summary><span className="coverage-dot"/><strong>Data sources</strong><span className={problems.length?"coverage-warning":""}>{problems.length?problems.slice(0,3).join(" · ")+(problems.length>3?` · +${problems.length-3} more`:""):`${entries.length} ${entries.length===1?"source":"sources"} up to date`}</span><span className="coverage-more">Details</span></summary><div className="coverage-content"><p>Selected: {prettyRange(range)}. History shows imported dates, including zero-activity days supplied by a source. Missing dates are not proof of zero activity.</p><div className="overflow-x-auto"><table><thead><tr>{[...(list.length>1?["Client"]:[]),"Source","Linked","Imported history","Selected days","Last successful sync"].map(h=><th key={h}>{h}</th>)}</tr></thead><tbody>{entries.map(e=><tr key={`${e.client}:${e.source}`}>{list.length>1&&<td>{e.client}</td>}<td><strong>{e.label}</strong><span className="block">{!e.connected?"Historical · disconnected":e.error?"Latest sync failed":e.row?"Linked":"Linked · awaiting data"}</span></td><td>{e.linked?prettyDate(e.linked):"Not recorded"}</td><td>{e.row?`${e.row.first} → ${e.row.last}`:"No imported data"}</td><td><span className={e.row?.selected?"":"text-amber-700"}>{e.row?.selected??0} / {days} days</span>{(e.row?.selected??0)<days&&<span className="block text-amber-700">Partial / unavailable</span>}</td><td>{e.lastSync?prettyDate(e.lastSync):"Not recorded"}</td></tr>)}</tbody></table></div><p>Older connections did not record link or successful-sync timestamps; those dates are shown as “Not recorded”. New links and syncs are tracked from now on. Search Console can lag by 2–3 days.</p></div></details>;
}
