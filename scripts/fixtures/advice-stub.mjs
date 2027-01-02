/** Stands in for lib/advice.ts in tests that load modules without a database: the real rules, for one made-up client (no rules by default). */
import * as rules from "../../lib/advice-rules.ts";
import * as pageKw from "../../lib/page-keyword-rules.ts";
import * as advicePage from "../../lib/page-advice-rules.ts";
import * as spam from "../../lib/spam-rules.ts";
export const adviceStub = (client = {}) => {
  const a = rules.adviceFor({ name: "Test client", website: null, profile: null, services: [], rules: [], keywords: [], ...client });
  const problems = (check) => async (rows) => new Map(rows.map((r) => [r.id, check(r)]).filter(([, h]) => h.length));
  const out = {
    "./advice-rules": rules, "./spam-rules": spam, "./page-keyword-rules": pageKw, "./page-keywords": { pageKeywords: async () => pageKw.pageKeywordLookup([]) },
    "./phrase-owners": { phraseOwners: async () => ({ owners: [], mapped: false }) }, "./page-advice-rules": advicePage,
    "./advice": { acceptIdea: async (i, ok) => { if (a.check(rules.ideaSuggestion(i)).length && !ok) throw new Error("Not approved"); return {}; }, adviceOf: async () => a, checkedIdeas: async (_id, rows) => rows.map((row) => ({ row, why: a.check(rules.ideaSuggestion(row))[0]?.text ?? null })), allowedIdeas: async (_id, rows) => rows.filter((r) => !a.check(rules.ideaSuggestion(r)).length), ideaProblems: problems((r) => a.check(rules.ideaSuggestion(r))), articleProblems: problems((r) => a.check({ title: r.title, text: r.article, keywords: r.keywords, newPage: true })) },
  };
  return { ...out, "@/lib/advice": out["./advice"], "@/lib/advice-rules": rules };
};
