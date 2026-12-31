import type { TextVersionView } from "@qp/api-client";
import { createTranslator } from "@qp/ui";
import type { JSX } from "@solidjs/web";
import { For, Show, createMemo } from "solid-js";

import { words } from "./messages.en";

const w = createTranslator(words);

/** What a file says of itself, each with its name. Nobody has checked it. */
export function AboutFile(props: { about: TextVersionView["about"] }): JSX.Element {
  const says = createMemo(() => {
    const { id, title, language, version, released, url } = props.about;
    return [
      id && w("aboutId", { value: id }),
      title && w("aboutTitle", { value: title }),
      language && w("aboutLanguage", { value: language }),
      version && w("aboutVersion", { value: version }),
      released && w("aboutReleased", { value: released }),
      url && w("aboutUrl", { value: url }),
    ].filter((one) => one !== undefined && one !== "");
  });
  return (
    <Show
      when={says().length > 0}
      fallback={<span class="text-ink-2">{w("fileSaysNothing")}</span>}
    >
      <ul>
        <For each={says()}>
          {(one) => (
            <li>
              <bdi>{one}</bdi>
            </li>
          )}
        </For>
      </ul>
    </Show>
  );
}
