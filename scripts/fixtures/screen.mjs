/** Loads one file of the app with stand-ins for what it imports, and reads a screen as the words a person sees. */
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import ts from "typescript";

const require = createRequire(import.meta.url), root = new URL("../../", import.meta.url);
/** The app's own pure files, for real. */
export const real = (file) => require(`../../${file}`);
/** Stands in for an import the test doesn't care about; nothing when put in a text or a list. */
export const anything = new Proxy(function () {}, { get: (_, k) => (k === Symbol.toPrimitive ? () => "" : k === Symbol.iterator ? [][Symbol.iterator].bind([]) : k === "then" || typeof k === "symbol" ? undefined : anything), apply: () => anything, construct: () => anything });
export const el = (type, props = {}) => ({ type, props });
const jsx = { jsx: (type, props) => ({ type, props }), jsxs: (type, props) => ({ type, props }), Fragment: ({ children }) => children };
/** Runs the file. An import that is neither named nor a package is refused, or stands for nothing with `loose`. */
export function load(file, imports = {}, { loose = false } = {}) {
  const code = ts.transpileModule(readFileSync(new URL(file, root), "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } }).outputText;
  const known = { "server-only": {}, "react/jsx-runtime": jsx, ...imports }, exports = {};
  new Function("exports", "require", code)(exports, (id) => { if (id in known) return known[id]; if (/^(\.|@\/|next\/|drizzle-orm|lucide-react)/.test(id)) { if (loose) return anything; throw Error(`${file}: unexpected import ${id}`); } return require(id); });
  return exports;
}
/** The screen as plain elements: its own components are run, stand-ins keep what was put in them. */
export async function draw(n) {
  n = await n;
  if (Array.isArray(n)) return Promise.all(n.map(draw));
  if (!n || typeof n !== "object" || !n.props) return n;
  if (typeof n.type === "function" && n.type !== anything) return draw(n.type(n.props));
  return { ...n, props: { ...n.props, children: await draw(n.props.children) } };
}
const BLOCK = /^(div|p|li|h\d|section|details|summary|form|button|a|td|th|small|label|ul|option)$/;
const raw = (n) => (n === null || n === undefined || typeof n === "boolean" || n === anything ? "" : Array.isArray(n) ? n.map(raw).join("") : typeof n === "object" ? (BLOCK.test(n.type) ? ` ${raw(n.props?.children)} ` : raw(n.props?.children)) : String(n));
/** What is written there, on one line. */
export const words = (n) => raw(n).replace(/\s+/g, " ").trim();
export const all = (n, match) => (Array.isArray(n) ? n.flatMap((x) => all(x, match)) : n && typeof n === "object" && n !== anything ? [...((typeof match === "function" ? match(n) : n.type === match) ? [n] : []), ...all(n.props?.children, match)] : []);
export const texts = (n, match) => all(n, match).map(words);

// ─── The Hub's own building blocks, as plain words ──────
const Button = ({ children, permission = "edit_content", formAction, name, value, confirm }) => el("button", { children, permission, formAction, name, value, confirm });
const ui = {
  PageHeader: ({ title, description, actions }) => el("h1", { children: [title, " ", description, " ", actions] }), Flash: () => null, Badge: ({ children }) => el("span", { children: [" ", children, " "] }), Empty: ({ title, children }) => el("div", { children: [title, ". ", children] }), Tabs: ({ items, active }) => el("nav", { children: items.map((i) => el("a", { href: i.href, children: `${i.label}${i.key === active ? "*" : ""} ` })) }),
  Card: ({ title, actions, children, id }) => el("section", { id, children: [title && el("h2", { children: title }), actions, children] }), Field: ({ label, hint, children }) => el("label", { children: [label, " ", children, " ", hint] }), Delta: () => null,
  NextStepCard: ({ label = "Do this next", title, children, action }) => el("div", { role: "next", children: [label, ": ", title, ". ", children, " ", action] }), Numbers: ({ cells }) => el("dl", { children: cells.filter(Boolean).map((c) => el("div", { children: [c.label, " ", c.value, c.hint && ` (${c.hint})`] })) }),
  FoldIntro: ({ children, action }) => el("p", { children: [children, " ", action] }),
  Fold: ({ title, hint, children, id, open }) => el("details", { id, open, children: [el("summary", { children: [title, hint && " | ", hint] }), children] }),
  Table: ({ head, children }) => el("table", { children: [head.map((h) => el("th", { children: h })), children] }),
};
const link = { default: ({ href, children, ...more }) => el("a", { href, children, ...more }) }, widgets = { SubmitButton: Button }, select = { Select: ({ children, ...more }) => el("select", { children, ...more }) }, can = { Can: ({ children }) => children, useAllowed: () => true };
/** Stand-ins for what every screen is made of, under both ways the files import them. */
export const parts = Object.fromEntries([["ui", ui], ["client-link", link], ["client-widgets", widgets], ["select", select], ["permissions", can], ["open-fold", { OpenFold: () => null }], ["choose-client", { ChooseClient: ({ why }) => el("div", { children: ["Pick a client. ", why] }) }], ["move-arrow", { OutArrow: () => "↗" }], ["channel-tools", { CopyText: ({ label = "Copy", text }) => el("button", { children: label, text }) }]].flatMap(([f, x]) => [[`./${f}`, x], [`@/components/${f}`, x]]));
