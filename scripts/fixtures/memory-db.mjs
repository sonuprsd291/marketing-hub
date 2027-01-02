/**
 * A small database in memory, so real code runs against plain rows. A condition is a function of the row,
 * so a wrong filter shows in the result. `answer` stands in for handwritten SQL: it gets the text, the row and the values.
 * `defaults`: what the database itself fills in for a new row of a table.
 */
const isColumn = (x) => !!x && typeof x === "object" && "$of" in x;
const key = (v) => (v instanceof Date ? v.getTime() : v);
export function memoryDb(given, answer = () => undefined, defaults = {}) {
  const rows = Object.fromEntries(Object.entries(given).map(([t, list]) => [t, list.map((r) => ({ ...r }))]));
  const names = new Map(), columns = Object.fromEntries(Object.keys(rows).map((t) => {
    const table = new Proxy({}, { get: (_, k) => (typeof k === "string" ? { $of: t, name: k } : undefined) });
    names.set(table, t); return [t, table];
  }));
  const value = (x, at) => (isColumn(x) ? at[x.$of]?.[x.name] : x?.$sql ? answer(x.$sql, at, x.values) : x);
  const holds = (c, at) => (typeof c === "function" ? c(at) : c?.$sql ? answer(c.$sql, at, c.values) ?? true : c === undefined);
  const less = (a, b) => { const x = key(a), y = key(b); return x === y ? 0 : x === null || x === undefined ? 1 : y === null || y === undefined ? -1 : x < y ? -1 : 1; };
  const orm = {
    eq: (a, b) => (at) => key(value(a, at)) === key(value(b, at)), ne: (a, b) => (at) => key(value(a, at)) !== key(value(b, at)), not: (c) => (at) => !holds(c, at),
    inArray: (a, list) => (at) => list.map(key).includes(key(value(a, at))), notInArray: (a, list) => (at) => !list.map(key).includes(key(value(a, at))), isNull: (a) => (at) => (value(a, at) ?? null) === null, isNotNull: (a) => (at) => (value(a, at) ?? null) !== null,
    gt: (a, b) => (at) => less(value(a, at), value(b, at)) > 0, gte: (a, b) => (at) => less(value(a, at), value(b, at)) >= 0, lt: (a, b) => (at) => less(value(a, at), value(b, at)) < 0, lte: (a, b) => (at) => less(value(a, at), value(b, at)) <= 0,
    and: (...all) => (at) => all.every((c) => holds(c, at)), or: (...all) => (at) => all.some((c) => c !== undefined && holds(c, at)),
    asc: (c) => ({ by: c, way: 1 }), desc: (c) => ({ by: c, way: -1 }),
    sql: (text, ...values) => ({ $sql: text.map((t, i) => t + (i < values.length ? (isColumn(values[i]) ? values[i].name : "?") : "")).join(""), values }),
  };
  /** What a query gives back, as a promise with the steps of a query on it. */
  const query = (pick) => {
    const q = { from: null, joins: [], where: undefined, order: [], limit: Infinity };
    const run = () => {
      let list = rows[q.from].map((r) => ({ [q.from]: r }));
      for (const j of q.joins) list = list.flatMap((at) => { const hits = rows[j.table].map((r) => ({ ...at, [j.table]: r })).filter((x) => holds(j.on, x)); return hits.length || !j.left ? hits : [at]; });
      list = list.filter((at) => holds(q.where, at));
      for (const o of [...q.order].reverse()) { const { by, way } = o.by ? o : { by: o, way: 1 }; list = [...list].sort((a, b) => way * less(value(by, a), value(by, b))); }
      return list.slice(0, q.limit).map((at) => (pick ? Object.fromEntries(Object.entries(pick).map(([k, c]) => [k, value(c, at)])) : { ...at[q.from] }));
    };
    const step = (set) => (...a) => { set(...a); return api; };
    const api = {
      from: step((t) => { q.from = names.get(t); }), innerJoin: step((t, on) => q.joins.push({ table: names.get(t), on })), leftJoin: step((t, on) => q.joins.push({ table: names.get(t), on, left: true })),
      where: step((c) => { q.where = c; }), orderBy: step((...o) => { q.order = o; }), limit: step((n) => { q.limit = n; }), groupBy: step(() => {}), then: (ok, no) => Promise.resolve().then(run).then(ok, no), catch: (no) => Promise.resolve().then(run).catch(no),
    };
    return api;
  };
  const change = (act) => { let where; const run = () => act(where).map((r) => ({ ...r })); const api = { where: (c) => { where = c; return api; }, returning: () => api, onConflictDoNothing: () => api, onConflictDoUpdate: () => api, then: (ok, no) => Promise.resolve().then(run).then(ok, no), catch: (no) => Promise.resolve().then(run).catch(no) }; return api; };
  const found = (t, c) => rows[t].filter((r) => holds(c, { [t]: r }));
  let n = 0;
  const db = {
    select: query, selectDistinct: query,
    insert: (table) => ({ values: (v) => change(() => [v].flat().map((x) => { const t = names.get(table), row = { id: `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`, createdAt: new Date(), ...defaults[t], ...x }; rows[t].push(row); return row; })) }),
    update: (table) => ({ set: (v) => change((c) => found(names.get(table), c).map((r) => { const at = { [names.get(table)]: r }; for (const [k, x] of Object.entries(v)) if (x !== undefined) r[k] = value(x, at); return r; })) }),
    delete: (table) => change((c) => { const t = names.get(table), gone = found(t, c); rows[t] = rows[t].filter((r) => !gone.includes(r)); return gone; }),
    query: Object.fromEntries(Object.keys(rows).map((t) => [t, { findFirst: async ({ where } = {}) => { const r = found(t, where)[0]; return r && { ...r }; }, findMany: async ({ where } = {}) => found(t, where).map((r) => ({ ...r })) }])),
  };
  return { db, orm, columns, rows };
}
