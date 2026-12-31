import { message } from "@qp/ui";

import type { SameTexts } from "~/lib/i18n/types";

import type { texts as en } from "./messages.en";

/** Not reviewed yet: docs/i18n-review.md. */
export const texts: SameTexts<typeof en> = {
  title: "Réglages",
  language: {
    title: "Langue",
  },
  guest: {
    text: "Vous n’êtes pas connecté. Il n’est pas nécessaire d’avoir un compte pour écouter.",
    signIn: "Se connecter",
    signUp: "Créer un compte",
  },
  account: {
    title: "Compte",
    unreachable: "Votre compte est injoignable pour le moment.",
    failed: "Votre compte n’a pas pu être affiché.",
    name: "Nom",
    email: "Adresse e-mail",
    password: "Mot de passe",
    hidden: "Non affiché",
    change: "Modifier",
    changeName: "Changer de nom",
    changeEmail: "Changer d’adresse e-mail",
    changePassword: "Changer de mot de passe",
    unconfirmed: "Pas encore confirmée.",
    confirm: "La confirmer",
  },
  pending: {
    both: message<{ email: string }>(
      "Changement vers {{ email }} en cours. Ouvrez les liens des e-mails envoyés aux deux adresses.",
    ),
    one: message<{ email: string }>(
      "Changement vers {{ email }} en cours. Ouvrez le lien de l’e-mail envoyé à cette adresse.",
    ),
    keep: "Garder l’ancienne adresse",
    kept: "L’adresse reste la même",
    failed: "Le changement n’a pas été annulé.",
  },
  name: {
    save: "Enregistrer",
    saved: "Nom enregistré",
  },
  password: {
    text: "Vous serez déconnecté sur vos autres appareils et resterez connecté ici.",
    save: "Enregistrer le mot de passe",
    saved: "Mot de passe changé",
  },
  emails: {
    title: "E-mails",
    text: "Quand vous envoyer un e-mail. Ce qui concerne le compte lui-même, comme un nouveau mot de passe, arrive toujours.",
    shared: "Quelqu’un partage une liste d’écoute avec vous",
    reciter: "Un récitateur d’une de vos listes d’écoute n’est plus disponible",
    link: "Le lien public d’une de vos listes d’écoute est désactivé",
    failed: "Vos choix n’ont pas pu être affichés.",
    notSaved: "Non enregistré.",
  },
  signOut: {
    title: "Se déconnecter",
    here: "Se déconnecter ici",
    everywhere: "Se déconnecter partout",
    failed: "Vous êtes toujours connecté.",
    askTitle: "Se déconnecter sur tous les appareils ?",
    askText: "Vous serez aussi déconnecté ici, et vous vous reconnecterez avec votre mot de passe.",
  },
};
