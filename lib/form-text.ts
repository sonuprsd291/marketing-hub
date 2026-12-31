/** What a refused form or edit got wrong, in plain words: which box, and what fits in it. Pure, so the tests can load it. */
type Issue = { code?: string; message?: string; path: PropertyKey[]; origin?: string; maximum?: number | bigint; minimum?: number | bigint; format?: string; errors?: Issue[][] };

/** A choice between shapes lists what each one missed. The shape that was meant is the one read furthest. */
const read = (issues: Issue[]): Issue[] => issues.flatMap((i) => (i.errors?.length ? read(i.errors.flat()).map((x) => ({ ...x, path: [...i.path, ...x.path] })) : [i]));
const at = (v: unknown, path: PropertyKey[]): unknown => path.reduce<unknown>((x, k) => (x && typeof x === "object" ? (x as Record<PropertyKey, unknown>)[k] : undefined), v);

/** Null when the box isn't one of `boxes` or the problem isn't one a person can fix there. */
export function whatIsWrong(error: { issues: unknown[] }, input: unknown, boxes: Record<string, string>): string | null {
  const all = read(error.issues as Issue[]).sort((a, b) => b.path.length - a.path.length);
  for (const i of all) {
    const key = i.path.filter((p) => typeof p === "string").at(-1) as string | undefined, box = key !== undefined && Object.hasOwn(boxes, key) ? boxes[key] : null; if (!box) continue;
    const v = at(input, i.path), max = Number(i.maximum), min = Number(i.minimum);
    if (i.code === "too_big" && i.origin === "string") return `${typeof i.path.at(-1) === "number" ? `One entry in “${box}”` : `“${box}”`} is too long: ${typeof v === "string" ? `${v.length} characters, and ` : ""}up to ${max} fit.${typeof v === "string" && typeof i.path.at(-1) === "number" ? ` It starts with “${v.trim().slice(0, 40)}”. Put one entry per line.` : ""}`;
    if (i.code === "too_big" && i.origin === "array") return `“${box}” takes up to ${max.toLocaleString("en-IN")} entries.${Array.isArray(v) ? ` This has ${v.length.toLocaleString("en-IN")}.` : ""}`;
    if (i.code === "too_big") return `“${box}” can be ${max.toLocaleString("en-IN")} at most.`;
    if (i.code === "too_small" && i.origin === "string") return min <= 1 ? `Fill in “${box}”.` : `“${box}” needs at least ${min} characters.`;
    if (i.code === "too_small" && i.origin === "array") return `Add at least ${min === 1 ? "one entry" : `${min} entries`} to “${box}”.`;
    if (i.code === "too_small") return `“${box}” has to be ${min.toLocaleString("en-IN")} or more.`;
    if (i.code === "invalid_format") return i.format === "email" ? `“${box}” needs an email address, such as name@example.com.` : i.format === "url" ? `“${box}” needs a full web address, starting with https://.` : `“${box}” isn't written the way the Hub needs it.`;
    if (i.code === "custom" && i.message && i.message !== "Invalid input") return i.message;
    if (i.code === "invalid_type") return v === undefined || v === null || v === "" ? `Fill in “${box}”.` : `“${box}” isn't written the way the Hub needs it.`;
  }
  return null;
}

/** Something the person typed doesn't fit. The message is written for them, so it can be shown as it is. */
export class BoxProblem extends Error {}
type Reads<T> = { safeParse: (v: unknown) => { success: true; data: T } | { success: false; error: { issues: unknown[] } } };
/** Reads a form, or says which box is wrong. `boxes` names each typed box as the person sees it. */
export function readForm<T>(boxes: Record<string, string>, schema: Reads<T>, input: unknown): T {
  const r = schema.safeParse(input); if (r.success) return r.data;
  throw new BoxProblem(whatIsWrong(r.error, input, boxes) ?? "Something in the form was not understood. Reload the page and try again.");
}
/** The same for one box. */
export function readBox<T>(box: string, schema: Reads<T>, value: unknown): T {
  const r = schema.safeParse(value); if (r.success) return r.data;
  const issues = (r.error.issues as Issue[]).map((i) => ({ ...i, path: ["box", ...i.path] }));
  throw new BoxProblem(whatIsWrong({ issues }, { box: value }, { box }) ?? `“${box}” isn't written the way the Hub needs it.`);
}
