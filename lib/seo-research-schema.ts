/** The shape of a keyword research edit, checked before it is applied: from the screen and from the Claude connector. */
import { z } from "zod";
import { PROFILE_FIELDS } from "./business-profile";
import { EXCLUDE_REASON_LABEL, PRIORITY_LABEL, SERP_SHOWS_LABEL, SERVICE_KIND_LABEL, SOP_INTENT_LABEL, VERDICT_LABEL } from "./seo-sop-keywords";
import { MAX_ENTRY, type Edit } from "./seo-research-edit";

/** What each part of an edit is called on the screen, to say what is wrong with it. */
export const EDIT_BOXES: Record<string, string> = { name: "Name", areas: "Areas served", segments: "Who buys it", alternatives: "What buyers compare it with", problems: "Problems it solves", pillarUrl: "Main page", area: "Area", word: "Always exclude", k: "Keywords", kws: "Keywords", ids: "Keywords", ...Object.fromEntries(PROFILE_FIELDS.map((f) => [f.key, f.label])) };
const keys = <T extends string>(l: Record<T, string>) => z.enum(Object.keys(l) as [T, ...T[]]);
const id = z.uuid(), ids = z.array(id).min(1).max(20000), group = z.string().min(1).max(400), pages = z.enum(["update", "leave"]).optional(), words = z.array(z.string().max(MAX_ENTRY)).max(100);
export const fieldsSchema = z.object({ verdict: keys(VERDICT_LABEL), reason: keys(EXCLUDE_REASON_LABEL).nullable(), intent: keys(SOP_INTENT_LABEL), service: id.nullable(), area: z.string().max(80).nullable(), priority: keys(PRIORITY_LABEL).nullable(), google: keys(SERP_SHOWS_LABEL).nullable() }).partial().strict();
export const serviceSchema = z.object({ name: z.string().max(200), kind: keys(SERVICE_KIND_LABEL), segments: words, problems: words, alternatives: words, areas: words, pillarUrl: z.url().max(500).nullable(), sort: z.number().int() }).partial().strict();
const one = z.discriminatedUnion("op", [
  z.object({ op: z.literal("set"), ids, set: fieldsSchema, own: z.boolean().optional(), undecided: z.boolean().optional(), pages }),
  z.object({ op: z.literal("reset"), ids, fields: z.array(z.enum(["verdict", "reason", "intent", "service", "area", "priority", "google", "group"])).min(1), pages }),
  z.object({ op: z.literal("join"), ids, to: group, with: z.array(id).max(20000).optional(), name: z.string().max(160).optional(), pages }),
  z.object({ op: z.literal("name"), key: group, name: z.string().max(160), ids, pages }),
  z.object({ op: z.literal("main"), key: group, id: id.nullable(), ids, pages }),
  z.object({ op: z.literal("add"), kws: z.array(z.object({ id, k: z.string().max(300) })).min(1).max(5000), pages }),
  z.object({ op: z.literal("remove"), ids, pages }), z.object({ op: z.literal("restore"), ids, pages }),
  z.object({ op: z.literal("rule"), word: z.string().max(80), reason: keys(EXCLUDE_REASON_LABEL), on: z.boolean(), pages }),
  z.object({ op: z.literal("profile"), set: z.partialRecord(z.enum(PROFILE_FIELDS.map((f) => f.key) as [string, ...string[]]), z.string().max(6000)), pages }),
  z.object({ op: z.literal("service"), id, set: serviceSchema.nullable(), pages }),
]);
export const editSchema = z.union([one, z.object({ op: z.literal("batch"), edits: z.array(one).min(1).max(5000), label: z.string().max(200).optional(), pages })]) as unknown as z.ZodType<Edit>;
