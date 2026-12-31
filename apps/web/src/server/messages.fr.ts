import type { SameTexts } from "~/lib/i18n";

import type { texts as en } from "./messages.en";

/** Not reviewed yet: docs/i18n-review.md. */
export const texts: SameTexts<typeof en> = {
  app: {
    description:
      "Écoutez le Coran verset par verset : l’arabe, puis les traductions de votre choix, toutes lues par une voix humaine.",
  },
  offline: {
    title: "Vous êtes hors ligne",
    text: "Cette page nécessite une connexion. Vérifiez la vôtre, puis réessayez.",
    again: "Réessayer",
  },
  failed: {
    title: "Un problème est survenu",
    text: "Cette page n’a pas pu être créée. Réessayez dans un instant.",
  },
  link: {
    noScript:
      "Activez JavaScript dans votre navigateur, puis ouvrez de nouveau le lien de l’e-mail.",
  },
};
