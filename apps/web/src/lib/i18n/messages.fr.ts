import { message } from "@qp/ui";

import type { SameTexts } from "~/lib/i18n/types";

import type { texts as en } from "./messages.en";

/** Not reviewed yet: docs/i18n-review.md. */
export const texts: SameTexts<typeof en> = {
  shell: {
    brand: "quranprism",
    pageTitle: message<{ page: string }>("{{ page }} · quranprism"),
    navigation: "Navigation principale",
    skipToContent: "Aller au contenu",
    toTop: "Haut de la page",
    loading: "Chargement…",
    tryAgain: "Réessayer",
    menu: "Menu",
    more: "Plus",
    account: "Compte",
    accountMenu: message<{ name: string }>("Compte de {{ name }}"),
    signOut: "Se déconnecter",
    signOutFailed: "La déconnexion n’a pas abouti.",
    language: "Langue",
    languageFailed: message<{ language: string }>(
      "La page n’a pas pu être affichée en {{ language }}. Vérifiez votre connexion.",
    ),
    pageFailedTitle: "Un problème est survenu",
    pageFailed: "Cette page a cessé de fonctionner.",
    partFailed: "Ce contenu n’a pas pu être affiché.",
    promise: "Gratuit et sans publicité.",
    noScript:
      "L’écoute nécessite JavaScript. Activez-le dans votre navigateur, puis rechargez la page.",
  },
  session: {
    leftOpen:
      "Vous êtes déconnecté ici, mais le serveur n’a pas répondu : la déconnexion n’a pas pu être confirmée. Réessayez avant que quelqu’un d’autre n’utilise ce navigateur.",
    signedOut: "Vous êtes déconnecté.",
  },
  search: {
    label: "Rechercher",
    example: "Sourate ou verset, par exemple 2:255",
  },
  nav: {
    home: "Sourates",
    search: "Rechercher",
    playlists: "Listes d’écoute",
    bookmarks: "Signets",
    history: "Historique",
    settings: "Réglages",
    sources: "Sources",
    donate: "Faire un don",
    sponsors: "Donateurs",
    privacy: "Politique de confidentialité",
    terms: "Conditions d’utilisation",
    signIn: "Se connecter",
    signUp: "Créer un compte",
  },
  notFound: {
    title: "Page introuvable",
    text: "Il n’y a pas de page à cette adresse. Elle a peut-être été déplacée, ou le lien est incomplet.",
    home: "Voir toutes les sourates",
  },
  ui: {
    close: "Fermer",
    cancel: "Annuler",
    more: "Plus",
    tryAgain: "Réessayer",
    working: "En cours",
    slow: "C’est plus long que d’habitude.",
    loadFailed: "Le chargement a échoué.",
    refreshFailed: "L’actualisation a échoué. Voici ce que nous avions.",
    partFailed: "Cette partie de la page ne s’est pas chargée.",
    reload: "Recharger la page",
    notices: "Messages",
    theme: "Thème",
    themeSystem: "Système",
    themeLight: "Clair",
    themeDark: "Sombre",
    show: "Afficher",
    hide: "Masquer",
    required: "Remplissez ce champ.",
    requiredTick: "Cochez cette case pour continuer.",
    requiredChoice: "Choisissez une réponse.",
    invalid: "Vérifiez cette valeur. Elle ne peut pas être utilisée ainsi.",
    invalidEmail: "Saisissez une adresse e-mail complète, par exemple nom@example.com.",
    noLongerOffered: "Plus proposé",
    problems: {
      one: message<{ count: string }>("{{ count }} point à corriger"),
      other: message<{ count: string }>("{{ count }} points à corriger"),
    },
    unsaved: "Modifications non enregistrées",
    stillSaving: "Votre dernière modification est encore en cours d’enregistrement.",
    readingAgain: "Recherche de modifications.",
    notReadAgain: "Une nouvelle lecture n’a pas été possible.",
    gone: "Cet élément n’existe plus.",
    changedTo: message<{ value: string }>(
      "La valeur est maintenant {{ value }}. Votre saisie est conservée et la remplacera à l’enregistrement.",
    ),
    changedMeanwhile:
      "Cette valeur a changé depuis l’ouverture. Votre saisie est conservée et la remplacera à l’enregistrement.",
    nothing: "vide",
    quoted: message<{ text: string }>("« {{ text }} »"),
    useThis: "Utiliser cette valeur",
    showAll: "Tout afficher",
    showLess: "Afficher moins",
    fieldsChanged: {
      one: message<{ count: string }>(
        "{{ count }} champ a changé depuis l’ouverture. Vérifiez-le avant d’enregistrer.",
      ),
      other: message<{ count: string }>(
        "{{ count }} champs ont changé depuis l’ouverture. Vérifiez-les avant d’enregistrer.",
      ),
    },
    saved: "Enregistré",
    discarded: "Modifications abandonnées",
    save: "Enregistrer",
    discard: "Abandonner",
    leaveTitle: "Quitter sans enregistrer ?",
    leaveText:
      "Ce que vous avez saisi sur cette page n’est pas enregistré et sera perdu si vous la quittez.",
    leaveSavingTitle: "Quitter pendant l’enregistrement ?",
    leaveSavingText:
      "L’enregistrement peut encore aboutir, mais vous ne le verrez pas. Ce que vous avez saisi depuis sera perdu.",
    savingTitle: "Enregistrement en cours",
    savingText:
      "Vous pourrez fermer dès que la réponse sera arrivée, dans 30 secondes au plus tard.",
    leave: "Quitter",
    stay: "Rester",
    typeToConfirm: message<{ value: string }>("Saisissez {{ value }} pour confirmer"),
    typedWrong: "Ce n’est pas identique. Vérifiez et réessayez.",
  },
  errors: {
    network: "Le serveur est injoignable. Vérifiez votre connexion.",
    noAnswer: "Le serveur n’a pas répondu à temps.",
    unreadable:
      "La réponse n’a pas pu être lue. Si ce réseau demande une connexion, faites-la d’abord.",
    signedOut: "Votre session n’a pas pu être confirmée. Reconnectez-vous.",
    forbidden: "Vous n’avez pas l’autorisation nécessaire.",
    notFound: "Cet élément n’existe pas ou a été supprimé.",
    conflict: "Cela est en conflit avec un élément déjà enregistré.",
    changedMeanwhile:
      "Cet élément a changé depuis son ouverture. Regardez-le de nouveau avant de continuer.",
    changedNotSent:
      "Rien n’a été envoyé, car cet élément a changé. S’il convient toujours, appuyez de nouveau sur le bouton.",
    invalid: "Une partie de votre saisie n’a pas été acceptée.",
    tooMany: "Trop de tentatives.",
    unavailable: "Le serveur est occupé.",
    unexpected: "Un problème est survenu de notre côté.",
    unexpectedReference: message<{ reference: string }>(
      "Un problème est survenu de notre côté. Référence : {{ reference }}.",
    ),
    maybeSaved: "L’enregistrement a peut-être tout de même abouti. Vérifiez avant de recommencer.",
    notSent:
      "Rien n’a été enregistré, car une autre modification était encore en cours. Réessayez.",
    waitAMoment: "Réessayez dans un instant.",
    waitSeconds: {
      one: message<{ count: string }>("Réessayez dans {{ count }} seconde."),
      other: message<{ count: string }>("Réessayez dans {{ count }} secondes."),
    },
    waitMinutes: {
      one: message<{ count: string }>("Réessayez dans {{ count }} minute."),
      other: message<{ count: string }>("Réessayez dans {{ count }} minutes."),
    },
    accountDisabled: "Ce compte est désactivé.",
    emailNotVerified:
      "Confirmez d’abord votre adresse e-mail. Le lien se trouve dans l’e-mail que nous vous avons envoyé.",
  },
};
