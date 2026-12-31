import type { SameTexts } from "~/lib/i18n";

import type { texts as en } from "./messages.en";

/** Not reviewed yet: docs/i18n-review.md. */
export const texts: SameTexts<typeof en> = {
  title: "Écoutez le Coran dans votre langue",
  description:
    "Écoutez le Coran verset par verset, gratuitement et sans publicité : l’arabe, puis les traductions de votre choix, toutes lues par une voix humaine.",
  about:
    "Chaque verset s’écoute d’abord en arabe, puis dans les langues de votre choix, toujours lu par une voix humaine. C’est gratuit, sans publicité et sans compte.",
  surahs: "Sourates",
};
