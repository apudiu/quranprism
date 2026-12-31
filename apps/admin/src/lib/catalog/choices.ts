// What a field asks the API for while somebody types: a Source, a Translator.
import { listSources, listTranslators } from "@qp/api-client";
import { useApiQuery } from "@qp/app/api-query";
import type { Choice } from "@qp/ui/form/inputs";
import { createSignal, onCleanup } from "solid-js";

import { languageName } from "./language-name";

const SEARCH_AFTER_MS = 250;

export interface Search {
  readonly choices: Choice[];
  /** The text they answer. */
  readonly choicesFor: string | undefined;
  readonly hasFailed: boolean;
  onSearch: (text: string) => void;
}

/** Not with each letter: what is typed when somebody stops for a moment. */
function useTyped(): [() => string | undefined, (text: string) => void] {
  const [typed, setTyped] = createSignal<string>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  onCleanup(() => clearTimeout(timer));
  return [
    typed,
    (text) => {
      clearTimeout(timer);
      timer = setTimeout(() => setTyped(text.trim()), text === "" ? 0 : SEARCH_AFTER_MS);
    },
  ];
}

interface Found {
  text: string;
  choices: (Choice & { id: string })[];
}

const searchOf = (
  found: { readonly data: Found | undefined; readonly error: Error | null },
  onSearch: (text: string) => void,
): Search => ({
  get choices() {
    return found.data?.choices ?? [];
  },
  get choicesFor() {
    return found.data?.text;
  },
  get hasFailed() {
    return found.error !== null;
  },
  onSearch,
});

/** Sources by their name. One whose deletion was asked for is no choice: nothing can be added to it. */
export function useSourceSearch(): Search {
  const [typed, onSearch] = useTyped();
  const found = useApiQuery<Found>(() => {
    const text = typed();
    return {
      queryKey: ["sources", { choose: text }],
      queryFn: async ({ signal }) => {
        const { items } = await listSources({ limit: 20, search: text || undefined }, { signal });
        return {
          text: text ?? "",
          choices: items
            .filter((one) => one.purge_asked_at === null)
            .map((one) => ({ id: one.id, value: one.id, label: one.name, detail: one.slug })),
        };
      },
      keepPrevious: true,
      enabled: text !== undefined,
    };
  });
  return searchOf(found, onSearch);
}

/** Translators by their name, each with the language, as two can have one name. */
export function useTranslatorSearch(): Search {
  const [typed, onSearch] = useTyped();
  const found = useApiQuery<Found>(() => {
    const text = typed();
    return {
      queryKey: ["translators", { choose: text }],
      queryFn: async ({ signal }) => {
        const { items } = await listTranslators(
          { limit: 20, search: text || undefined },
          { signal },
        );
        return {
          text: text ?? "",
          choices: items.map((one) => ({
            id: one.id,
            value: one.id,
            label: one.name,
            detail: languageName(one.language),
          })),
        };
      },
      keepPrevious: true,
      enabled: text !== undefined,
    };
  });
  return searchOf(found, onSearch);
}
