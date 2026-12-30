// Apart from the question, for pages that have no box.
/** What would be lost: something typed, or the answer to a save that is running. */
export type AtRisk = "typed" | "saving";

export const atRiskIn = (box: ParentNode | undefined): AtRisk | undefined =>
  box?.querySelector("form[data-saving]")
    ? "saving"
    : box?.querySelector("form[data-unsaved]")
      ? "typed"
      : undefined;
