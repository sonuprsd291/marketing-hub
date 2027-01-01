/** One setting: what it is on the left, the control on the right; stacked on phones. Pass `htmlFor` when the control has buttons of its own. */
export function SettingRow({ label, hint, htmlFor, children }: { label: React.ReactNode; hint?: React.ReactNode; htmlFor?: string; children: React.ReactNode }) {
  const text = <><b>{label}</b>{hint && <span>{hint}</span>}</>;
  return htmlFor ? <div className="setting-row"><label className="setting-row-text" htmlFor={htmlFor}>{text}</label><div className="setting-row-control">{children}</div></div>
    : <label className="setting-row"><span className="setting-row-text">{text}</span><span className="setting-row-control">{children}</span></label>;
}

/** An on/off setting inside a form that has its own Save button. */
export function SwitchRow({ label, hint, meta, ...input }: { label: string; hint?: React.ReactNode; meta?: string } & Pick<React.InputHTMLAttributes<HTMLInputElement>, "name" | "value" | "defaultChecked">) {
  return <label className="notify-row"><span className="min-w-0 flex-1"><b>{label}{meta && <small>{meta}</small>}</b>{hint && <span>{hint}</span>}</span><input type="checkbox" role="switch" className="switch" {...input} /></label>;
}
