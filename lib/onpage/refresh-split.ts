/** Pure helper (no server imports). Splits an AI refresh into the page body and the notes that must not be published (change log, facts to verify). */
export function splitRefresh(markdown: string) {
  const parts = markdown.split(/^#{1,3}\s*(Change log|Facts to verify)\s*$/im);
  const body = parts[0].trim();
  let changeLog = "", facts = "";
  for (let i = 1; i < parts.length; i += 2) { if (/change/i.test(parts[i])) changeLog = parts[i + 1].trim(); else facts = parts[i + 1].trim(); }
  return { body, changeLog, facts };
}
