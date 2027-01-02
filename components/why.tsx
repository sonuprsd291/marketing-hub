/** Why something is listed: three reasons, the rest behind a click. */
export const Why = ({ list }: { list: string[] }) => <>
  {list.length === 1 ? <p className="why-one">{list[0]}</p> : <ul className="why">{list.slice(0, 3).map((w) => <li key={w}>{w}</li>)}</ul>}
  {list.length > 3 && <details className="why-more"><summary>{list.length - 3} more</summary><ul className="why">{list.slice(3).map((w) => <li key={w}>{w}</li>)}</ul></details>}
</>;
