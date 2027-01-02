import { sourceEntries } from "@/lib/source-state";
import { prettyDate, prettyRange, type Range } from "@/lib/dates";
import type { Source } from "@/lib/metrics";
import { differenceInCalendarDays, parseISO } from "date-fns";

/** Each data source of these clients in plain words: connected or not, the last day with data, how long it has been quiet. `quiet`: nothing at all while every source is well, for pages that name the last day themselves. */
export async function DataCoverage({clientIds,range,sources,quiet=false}:{clientIds:string[];range:Range;sources?:Source[];quiet?:boolean}) {
  if(!clientIds.length)return null;
  const entries=await sourceEntries(clientIds,range,sources),many=clientIds.length>1,name=(e:(typeof entries)[number])=>`${many?`${e.client} · `:""}${e.label}`;
  const days=differenceInCalendarDays(parseISO(range.end),parseISO(range.start))+1;
  if(!entries.length)return <div className="data-coverage has-problems"><p className="coverage-line"><span className="coverage-dot"/><strong>Data sources</strong> <span className="coverage-warning">None connected yet</span></p></div>;
  // Normal reporting lag is not a problem; a failed sync or days of silence is.
  const problems=entries.filter(e=>e.state.alert||e.state.kind==="error"),off=entries.filter(e=>e.state.kind==="not_connected"),fresh=entries.filter(e=>e.state.kind==="collecting"),ok=entries.filter(e=>e.state.kind==="ok");
  const parts=[
    ...problems.slice(0,3).map(e=>`${name(e)}: ${e.state.alert?`no data for ${e.state.days} days`:"latest sync failed"}`),...(problems.length>3?[`+${problems.length-3} more`]:[]),
    ...(entries.length===1&&!problems.length?[`${name(entries[0])}: ${entries[0].state.text}`]:[...(ok.length?[`${ok.length} connected and up to date`]:[]),...(fresh.length?[fresh.length===1?`${name(fresh[0])}: ${fresh[0].state.text.replace(/^./,x=>x.toLowerCase())}`:`${fresh.length} still collecting`]:[]),...(off.length?[off.length===1?`${name(off[0])} not connected`:`${off.length} not connected`]:[])]),
  ];
  const warn=problems.length>0||(entries.length===1&&off.length===1);
  if(quiet&&!warn)return null;
  return <details className={`data-coverage ${warn?"has-problems":""}`}><summary><span className="coverage-dot"/>{warn&&<strong>Data sources</strong>}<span className={warn?"coverage-warning":""}>{entries.length>1&&ok.length===entries.length?"All data is up to date":parts.join(" · ")}</span><span className="coverage-more">Details</span></summary><div className="coverage-content"><p>Selected: {prettyRange(range)}. A day without data is not the same as a day with 0: the Hub only shows what each source sent.</p><div className="overflow-x-auto"><table><thead><tr>{[...(many?["Client"]:[]),"Source","Status","Data from","Selected days","Last successful sync"].map(h=><th key={h}>{h}</th>)}</tr></thead><tbody>{entries.map(e=><tr key={`${e.clientId}:${e.source}`}>{many&&<td>{e.client}</td>}<td><strong>{e.label}</strong></td><td><span className={e.state.alert||e.state.kind==="error"?"text-amber-700":""}>{e.state.text}</span></td><td>{e.first?`${prettyDate(e.first)} → ${prettyDate(e.last)}`:"—"}</td><td>{e.last?`${e.selected} / ${days} days`:"—"}</td><td>{e.lastSync?prettyDate(e.lastSync):e.connected?"Not recorded":"—"}</td></tr>)}</tbody></table></div><p>Search Console and Bing run about 3 days behind, the others 1 day. An alert is raised after 3 days without the data that should be here.</p></div></details>;
}
