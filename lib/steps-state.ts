export type StepState = "done" | "now" | "todo";

/** The first step that isn't done is the current one; steps before it are done, steps after it are still to do. */
export function withCurrent<T extends object>(steps: T[], done: boolean[]): (T & { state: StepState })[] {
  const first = done.findIndex((d) => !d);
  return steps.map((s, i) => ({ ...s, state: (first === -1 || i < first ? "done" : i === first ? "now" : "todo") as StepState }));
}

