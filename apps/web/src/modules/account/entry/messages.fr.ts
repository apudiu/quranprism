import { message } from "@qp/ui";

import type { SameTexts } from "~/lib/i18n/types";

import type { texts as en } from "./messages.en";

/** Not reviewed yet: docs/i18n-review.md. */
export const texts: SameTexts<typeof en> = {
  signUp: {
    title: "Créer un compte",
    listening: "Il n’est pas nécessaire d’avoir un compte pour écouter.",
    with: "Avec un compte, vous retrouvez sur chacun de vos appareils :",
    playlists: "vos listes d’écoute",
    bookmarks: "vos signets",
    history: "l’endroit où vous avez arrêté l’écoute",
    settings: "votre langue et vos réglages",
    name: "Nom",
    nameHint: "Le nom que nous utilisons dans l’application et dans les e-mails.",
    emailHint: "Nous vous envoyons un e-mail avec un lien pour la confirmer.",
    agree:
      "J’ai au moins 16 ans et j’accepte les conditions d’utilisation et la politique de confidentialité",
    agreeFirst: "Cochez cette case pour créer un compte.",
    submit: "Créer le compte",
    taken:
      "Il existe déjà un compte avec cette adresse. Connectez-vous, ou choisissez un nouveau mot de passe si vous avez oublié le vôtre.",
    invalidEmail: "Cette adresse ne fonctionne pas. Vérifiez qu’elle est bien écrite.",
    have: "Vous avez déjà un compte ?",
  },
  signIn: {
    title: "Se connecter",
    submit: "Se connecter",
    wrong: "L’adresse e-mail ou le mot de passe est incorrect.",
    locked:
      "Trop de mots de passe incorrects. Par sécurité, la connexion doit attendre un moment. Avec un nouveau mot de passe, vous pouvez vous connecter tout de suite.",
    forgot: "Mot de passe oublié ?",
    none: "Pas encore de compte ?",
    create: "En créer un",
  },
  forgot: {
    title: "Choisir un nouveau mot de passe",
    text: "Saisissez l’adresse e-mail de votre compte. Nous vous envoyons un lien pour choisir un nouveau mot de passe.",
    submit: "Envoyer le lien",
    sentTitle: "Consultez vos e-mails",
    sent: message<{ email: string }>(
      "S’il existe un compte pour {{ email }}, un e-mail est en route. Le lien qu’il contient fonctionne pendant une heure.",
    ),
    sentHint:
      "Pas d’e-mail après quelques minutes ? Regardez dans les courriers indésirables et vérifiez l’adresse ci-dessus.",
    another: "Utiliser une autre adresse",
  },
};
