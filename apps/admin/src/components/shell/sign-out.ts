import { atRiskIn, useAskLeave } from "@qp/ui/overlay";
import type { JSX } from "@solidjs/web";
import { createSignal, untrack, type Accessor } from "solid-js";

import { useSession } from "~/lib/session";

interface SignOut {
  /** Signs out at once. Only when something typed on the page would be lost, it asks first. */
  press: () => void;
  isBusy: Accessor<boolean>;
  /** Why it did not work: they are still signed in, and have to know. */
  error: Accessor<unknown>;
  /** Belongs beside the button. */
  Question: () => JSX.Element;
}

export function useSignOut(): SignOut {
  const { signOut } = useSession();
  const [ask, Question] = useAskLeave();
  const [isBusy, setBusy] = createSignal(false);
  const [error, setError] = createSignal<unknown>();
  const go = async (): Promise<void> => {
    if (untrack(isBusy)) return;
    setBusy(true);
    setError(undefined);
    try {
      await signOut();
    } catch (why) {
      setError(why);
    } finally {
      setBusy(false);
    }
  };
  const press = (): void => {
    const risk = atRiskIn(document);
    if (risk) ask(risk, () => void go());
    else void go();
  };
  return { press, isBusy, error, Question };
}
