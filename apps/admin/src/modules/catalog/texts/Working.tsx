import type { TextVersionView } from "@qp/api-client";
import { createTranslator } from "@qp/ui";
import { NotReady, Note } from "@qp/ui/feedback";
import type { JSX } from "@solidjs/web";
import { Show, createEffect, createSignal } from "solid-js";

import { AppLink } from "~/components/AppLink";

import { words } from "./messages.en";

const w = createTranslator(words);

/** A file of 20 MB takes seconds. */
const TOO_LONG_MS = 120_000;
/** When it was imported so long ago nobody has to wait two minutes more to be told. */
const LONG_AGO_MS = 600_000;

/** A job is at it. The page asks again by itself; this says so, and what to do when it hangs. */
export function Working(props: { version: TextVersionView }): JSX.Element {
  const [isLong, setLong] = createSignal(false);
  createEffect(
    () => ({ id: props.version.id, state: props.version.state, from: props.version.created_at }),
    ({ state, from }) => {
      const isOld = state === "importing" && Date.now() - Date.parse(from) > LONG_AGO_MS;
      setLong(isOld);
      if (isOld) return;
      const timer = setTimeout(() => setLong(true), TOO_LONG_MS);
      return () => clearTimeout(timer);
    },
  );
  const isReading = (): boolean => props.version.state === "importing";
  return (
    <Show when={isLong()} fallback={<NotReady text={isReading() ? w("reading") : w("building")} />}>
      <Note tone="attn" role="status" class="mt-6">
        {isReading() ? w("hangsImporting") : w("hangsBuilding")}{" "}
        <AppLink href={`/editions/${props.version.edition_id}/texts/new`} inText>
          {w("importAgain")}
        </AppLink>
      </Note>
    </Show>
  );
}
