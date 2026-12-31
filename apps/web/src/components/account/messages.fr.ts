import { message } from "@qp/ui";

import type { SameTexts } from "~/lib/i18n/types";

import type { texts as en } from "./messages.en";

/** Not reviewed yet: docs/i18n-review.md. */
export const texts: SameTexts<typeof en> = {
  fields: {
    email: "Adresse e-mail",
    emailExample: "nom@example.com",
    password: "Mot de passe",
    currentPassword: "Mot de passe actuel",
    newPassword: "Nouveau mot de passe",
    passwordHint: "Au moins 8 caractères. Quelques mots à la suite sont faciles à retenir.",
    passwordTooShort: "Utilisez au moins 8 caractères.",
    passwordTooLong: "Ce mot de passe est trop long.",
    passwordWrong: "Ce n’est pas votre mot de passe actuel.",
  },
  again: {
    send: "Renvoyer l’e-mail",
    sent: "C’est envoyé. Cela peut prendre quelques minutes ; regardez aussi dans les courriers indésirables.",
    failed: "L’e-mail n’a pas été envoyé.",
    inSeconds: {
      one: message<{ count: string }>("Vous pourrez le renvoyer dans {{ count }} seconde."),
      other: message<{ count: string }>("Vous pourrez le renvoyer dans {{ count }} secondes."),
    },
    inMinutes: {
      one: message<{ count: string }>("Vous pourrez le renvoyer dans {{ count }} minute."),
      other: message<{ count: string }>("Vous pourrez le renvoyer dans {{ count }} minutes."),
    },
  },
  unconfirmed: {
    title: "Confirmez d’abord votre adresse e-mail",
    text: message<{ email: string }>(
      "Nous avons envoyé un e-mail à {{ email }}. Ouvrez le lien qu’il contient, puis revenez ici.",
    ),
    told: "Votre adresse e-mail n’est pas encore confirmée. Vous pouvez écouter comme d’habitude. Pour certaines choses, comme changer de nom, il faudra d’abord la confirmer.",
    confirm: "La confirmer maintenant",
  },
  change: {
    title: "Changer d’adresse e-mail",
    both: "Nous envoyons un lien à votre ancienne adresse et un autre à la nouvelle. Le changement a lieu quand les deux sont confirmées.",
    one: "Nous envoyons un lien à la nouvelle adresse. Le changement a lieu quand vous l’ouvrez.",
    new: "Nouvelle adresse e-mail",
    submit: "Envoyer le lien",
    sent: "E-mail envoyé",
    same: "C’est déjà votre adresse.",
    taken: "Cette adresse est déjà celle d’un compte.",
    invalid: "Cette adresse ne fonctionne pas. Vérifiez qu’elle est bien écrite.",
  },
};
