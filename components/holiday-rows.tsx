"use client";
import { useState } from "react";
import { Plus, X } from "lucide-react";
import type { HolidayRow } from "@/lib/gbp-profile-rules";

/** Dates with their own hours. An empty hours box means closed all day. */
export function HolidayRows({ rows, today }: { rows: HolidayRow[]; today: string }) {
  const [list, setList] = useState(() => (rows.length ? rows : [{ date: "", hours: "" }]).map((r, id) => ({ ...r, id }))), next = Math.max(-1, ...list.map((r) => r.id)) + 1;
  return <div className="space-y-2">
    {list.map((r, i) => <div key={r.id} className="flex flex-wrap items-center gap-2">
      <input type="date" name="holidayDate" min={today} defaultValue={r.date} className="input w-40! shrink-0" aria-label={`Date ${i + 1}`} />
      <input name="holidayHours" defaultValue={r.hours} placeholder="Closed" className="input w-auto! min-w-32! flex-1" aria-label={`Hours on date ${i + 1}`} />
      <button type="button" className="btn btn-sm shrink-0" aria-label={`Remove date ${i + 1}`} onClick={() => setList(list.filter((x) => x.id !== r.id))}><X size={14} /></button>
    </div>)}
    <button type="button" className="btn btn-sm" onClick={() => setList([...list, { date: "", hours: "", id: next }])}><Plus size={14} /> Add a date</button>
  </div>;
}
