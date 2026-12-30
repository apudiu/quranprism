// Apart from the rest of the forms, for the frame of an app: it leaves on every page,
// and most of those have no form.
let accountIsLeaving = false;

/**
 * When a session ends the page is replaced at once, and what was typed goes with
 * it (ADR 0013). The browser must not offer to stay: the page is hidden by then,
 * and the next person may be the one who is asked.
 */
export function dropUnsaved(leaving: boolean): void {
  accountIsLeaving = leaving;
}

/** Until then a link that was pressed leads to a file. */
let fileUntil = 0;

/**
 * The next address the browser goes to is a file that it saves, so the page stays, and
 * what was typed as well. Chrome asks all the same whether to leave; Safari does not.
 */
export function savesFile(): void {
  fileUntil = Date.now() + 1000;
}

export function warnBeforeUnload(e: BeforeUnloadEvent): void {
  if (!accountIsLeaving && Date.now() > fileUntil) e.preventDefault();
}
