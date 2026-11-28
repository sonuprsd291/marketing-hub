export type StepState = "done" | "now" | "todo";

/** The first step that isn't done is the current one; steps before it are done, steps after it are still to do. */
export function withCurrent<T extends object>(steps: T[], done: boolean[]): (T & { state: StepState })[] {
  const first = done.findIndex((d) => !d);
  return steps.map((s, i) => ({ ...s, state: (first === -1 || i < first ? "done" : i === first ? "now" : "todo") as StepState }));
}


/** One-step-at-a-time pages: the step on screen is current; others show done or to do from the data. */
export function atStep<T extends object>(steps: T[], done: boolean[], current: number): (T & { state: StepState })[] {
  return steps.map((s, i) => ({ ...s, state: (i === current - 1 ? "now" : done[i] ? "done" : "todo") as StepState }));
}
