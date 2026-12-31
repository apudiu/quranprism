import { message } from "@qp/ui";

import type { SameTexts } from "~/lib/i18n/types";

import type { texts as en } from "./messages.en";

/** Not reviewed yet: docs/i18n-review.md. */
export const texts: SameTexts<typeof en> = {
  late: "Une partie de cette page n’est peut-être pas arrivée. Rechargez-la : le lien de l’e-mail reste valable.",
  verify: {
    title: "Confirmer votre adresse e-mail",
    text: "Encore une étape : appuyez sur le bouton pour confirmer votre adresse.",
    confirm: "Confirmer l’adresse",
    failed: "L’adresse n’a pas été confirmée.",
    doneTitle: "Votre adresse est confirmée",
    done: "Merci. Il n’y a plus rien à faire.",
    already: "Ce lien a déjà servi et votre adresse est confirmée. Il n’y a plus rien à faire.",
    sentTitle: "Consultez vos e-mails",
    sent: message<{ email: string }>(
      "Nous avons envoyé un e-mail à {{ email }}. Ouvrez le lien qu’il contient pour confirmer votre adresse. Il fonctionne pendant 24 heures.",
    ),
    sentHint: "Pas d’e-mail après quelques minutes ? Regardez dans les courriers indésirables.",
    wrongAddress: "L’adresse est incorrecte",
    meanwhile: "En attendant, vous pouvez écouter.",
    guest:
      "Nous vous avons envoyé un e-mail à la création de votre compte. Ouvrez le lien qu’il contient pour confirmer votre adresse.",
  },
  sendTo: {
    text: "S’il vous faut un nouvel e-mail, saisissez votre adresse ici.",
    submit: "Envoyer un nouvel e-mail",
    sent: message<{ email: string }>(
      "Si un compte avec l’adresse {{ email }} attend d’être confirmé, un e-mail est en route. Regardez aussi dans les courriers indésirables.",
    ),
    another: "Utiliser une autre adresse",
    invalid: "Cette adresse ne fonctionne pas. Vérifiez qu’elle est bien écrite.",
    confirmed: "Votre adresse est déjà confirmée ?",
  },
  reset: {
    title: "Choisir un nouveau mot de passe",
    text: "Vous serez ensuite déconnecté sur tous vos appareils, et vous vous connecterez avec le nouveau mot de passe.",
    submit: "Enregistrer le mot de passe",
    doneTitle: "Votre nouveau mot de passe est enregistré",
    done: "Ce compte est déconnecté sur tous les appareils. Connectez-vous avec le nouveau mot de passe.",
    none: "Pour choisir un nouveau mot de passe, il vous faut un lien de notre part. Nous l’envoyons à votre adresse e-mail.",
    again: "Obtenir un lien",
  },
  change: {
    title: "Confirmer le changement d’adresse",
    text: "Appuyez sur le bouton si vous voulez changer l’adresse e-mail de votre compte.",
    confirm: "Confirmer le changement",
    failed: "Le changement n’a pas été confirmé.",
    taken: "Un autre compte utilise cette adresse entre-temps. Votre adresse reste la même.",
    doneTitle: "L’adresse est changée",
    done: "Utilisez désormais la nouvelle adresse pour vous connecter.",
    halfTitle: "Encore une confirmation",
    half: "Cette adresse est confirmée. Ouvrez maintenant le lien de l’e-mail envoyé à l’autre adresse.",
    none: "Vous changez d’adresse e-mail dans les réglages.",
    settings: "Ouvrir les réglages",
  },
  dead: {
    title: "Ce lien ne fonctionne plus",
    verify:
      "Il a déjà servi, ou il date de plus de 24 heures. Si vous avez reçu plusieurs e-mails, seul le lien du dernier fonctionne.",
    reset:
      "Il a déjà servi, ou il date de plus d’une heure. Si vous avez reçu plusieurs e-mails, seul le lien du dernier fonctionne.",
    change:
      "Il a déjà servi, il date de plus de 24 heures, ou le changement a été annulé. Les réglages indiquent l’adresse de votre compte.",
  },
  goOn: {
    otherAccount: message<{ email: string }>(
      "Ce lien concernait un autre compte. Ici, vous êtes connecté avec {{ email }}.",
    ),
    signIn: "Se connecter",
    listen: "Aller aux sourates",
  },
};
