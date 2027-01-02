"use client";
import { useState } from "react";
import { PasswordInput } from "./password-input";
import { Field } from "./ui";

const ACCOUNTS = [
  ["same", "Yes, the key was renewed", "Reads on from where the old key stopped, so no day is skipped."],
  ["other", "No, another account", "Starts over with the last 7 days. Enquiries already stored stay."],
] as const;

/** The IndiaMART key. A new key for a linked client comes with a question: IndiaMART doesn't say whose account a key is for. `children`: what stands next to the key. */
export function IndiamartKey({ linked, children }: { linked: boolean; children: React.ReactNode }) {
  const [key, setKey] = useState("");
  return <>
    <Field label="CRM key" hint={linked ? "Leave blank to keep the saved one" : "IndiaMART Lead Manager → Import/Export Leads → CRM key (also emailed to the account owner)"}>
      <PasswordInput name="key" autoComplete="new-password" className="input" value={key} onChange={(e) => setKey(e.target.value)} />
    </Field>
    {children}
    {linked && key.trim() && <fieldset className="text-sm md:col-span-2">
      <legend className="label">Is the new key for the same IndiaMART account?</legend>
      <div className="grid gap-2">{ACCOUNTS.map(([value, label, detail]) => <label key={value} className="flex cursor-pointer gap-2"><input type="radio" name="account" value={value} required /><span><b>{label}</b> <span className="text-xs text-slate-500">· {detail}</span></span></label>)}</div>
    </fieldset>}
  </>;
}
