import { message } from "@qp/ui";

import type { SameTexts } from "~/lib/i18n";

import type { texts as en } from "./messages.en";

/** Not reviewed yet: docs/i18n-review.md. */
export const texts: SameTexts<typeof en> = {
  title: "Rechercher",
  found: {
    one: message<{ count: string }>("{{ count }} sourate"),
    other: message<{ count: string }>("{{ count }} sourates"),
  },
  nothing:
    "Aucun résultat. Essayez une partie d’un nom, un numéro ou un verset, par exemple 2:255.",
};
