import { z } from "zod";
import type { Edit } from "./seo-map-edit";

/** What each part of an edit is called on the screen, to say what is wrong with it. */
export const EDIT_BOXES: Record<string, string> = { name: "Page name", url: "Page address", pillar: "Topic", note: "Note", mergeInto: "Redirect to", main: "Main keyword", kw: "Main keyword", kws: "Keywords" };
const kws = z.array(z.string().min(1).max(200)).min(1).max(5000), id = z.uuid(), ids = z.array(id).min(1).max(6000), text = (n: number) => z.string().max(n);
const set = z.object({ name: text(160).nullable(), url: text(2000).nullable(), pillar: text(120).nullable(), type: text(40), intent: text(40), action: text(40), status: text(40), priority: text(40).nullable(), mergeInto: text(2000).nullable(), note: text(600).nullable() }).partial();
const one = z.discriminatedUnion("op", [
  z.object({ op: z.literal("move"), kws, to: id.nullable() }), z.object({ op: z.literal("main"), page: id, kw: text(200) }), z.object({ op: z.literal("merge"), pages: ids, into: id }),
  z.object({ op: z.literal("split"), kws, id, name: text(160).optional() }), z.object({ op: z.literal("add"), id, main: text(200).optional(), name: text(160).optional(), url: text(2000).nullish() }), z.object({ op: z.literal("set"), pages: ids, set }),
  z.object({ op: z.literal("remove"), pages: ids }), z.object({ op: z.literal("approve"), pages: ids, on: z.boolean() }), z.object({ op: z.literal("unlock"), pages: ids }), z.object({ op: z.literal("accept"), kws }), z.object({ op: z.literal("apart"), pages: z.array(id).length(2) }),
]);
/** Checks an edit that came from a browser. Field values are checked again by applyEdit. */
export const editSchema = z.union([one, z.object({ op: z.literal("batch"), edits: z.array(one).min(1).max(8000), label: text(200).optional() })]) as unknown as z.ZodType<Edit>;
