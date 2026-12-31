import { message } from "@qp/ui";

import { access } from "~/modules/access/messages.en";
import { catalog } from "~/modules/catalog/messages.en";

import { inputs } from "./inputs.en";

/**
 * The text of the frame and of what every page has. It loads with the first page, so the words
 * of a page itself are not here: they are in messages.en.ts of its area, and come with it. A
 * module gives only what it says in the navigation.
 */
export const en = {
  shell: {
    brand: "quranprism admin",
    pageTitle: message<{ page: string }>("{{ page }} · quranprism admin"),
    navigation: "Main",
    account: "Account",
    accountMenu: message<{ email: string }>("Account of {{ email }}"),
    webApp: "Open quranprism",
    signOut: "Sign out",
    signOutFailed: "You could not be signed out.",
    menu: "Menu",
    more: "More",
    loading: "Loading…",
    opening: "One moment",
    tryAgain: "Try again",
    unreachable: "The server could not be reached. You may still be signed in.",
    pageFailedTitle: "Something went wrong",
    pageFailed: "This page stopped working.",
    partFailed: "This could not be shown.",
    skipToContent: "Skip to content",
    toTop: "Back to top",
    slowStart: "This page is taking too long to start. Reload it to try again.",
  },
  // The first page.
  start: {
    title: "Start",
  },
  // Groups of the navigation.
  groups: {
    catalog: "Catalog",
    access: "People and access",
  },
  states: {
    noAccess: "No access",
    noAccessText: "You don't have access to this page. Ask whoever manages the groups.",
    notFound: "This does not exist, or it was removed.",
  },
  notStaff: {
    title: "This is for staff",
    text: message<{ email: string }>(
      "You are signed in as {{ email }}, and this account has nothing to manage here. If it should, ask whoever manages the groups.",
    ),
    unconfirmed: message<{ email: string }>(
      "Confirm your email address first. The link is in the email we sent to {{ email }}. You can ask for a new one on quranprism.",
    ),
    leaving: "You are taken to quranprism in 10 seconds.",
    go: "Go to quranprism",
    stay: "Stay here",
  },
  // What the shared parts say themselves: lib/ui.tsx hands it to them.
  ui: {
    close: "Close",
    cancel: "Cancel",
    more: "More",
    tryAgain: "Try again",
    working: "Working",
    slow: "This is taking longer than usual.",
    loadFailed: "We could not load this.",
    refreshFailed: "Could not refresh. Showing what we had.",
    partFailed: "This part of the page did not load.",
    reload: "Reload the page",
    notices: "Messages",
    theme: "Theme",
    themeSystem: "System",
    themeLight: "Light",
    themeDark: "Dark",
    show: "Show",
    hide: "Hide",
    required: "Fill this in.",
    requiredTick: "Tick this to go on.",
    requiredChoice: "Choose one.",
    invalid: "Check this. It cannot be used as it is.",
    invalidEmail: "Enter a full email address, such as name@example.com.",
    noLongerOffered: "No longer offered",
    problems: message<{ count: string }>("{{ count }} things to correct"),
    unsaved: "Unsaved changes",
    stillSaving: "Your last change is still being saved.",
    readingAgain: "Checking for changes.",
    notReadAgain: "This could not be read again.",
    gone: "This is no longer there.",
    changedTo: message<{ value: string }>(
      "This is now {{ value }}. Your entry is kept, and replaces it when you save.",
    ),
    changedMeanwhile:
      "This value has changed since you opened this. Your entry is kept, and replaces it when you save.",
    nothing: "empty",
    quoted: message<{ text: string }>("“{{ text }}”"),
    useThis: "Use this value",
    showAll: "Show all",
    showLess: "Show less",
    fieldsChanged: message<{ count: string }>(
      "{{ count }} fields have changed since you opened this. Look at each before you save.",
    ),
    saved: "Saved",
    discarded: "Changes discarded",
    save: "Save",
    discard: "Discard",
    leaveTitle: "Leave without saving?",
    leaveText: "What you typed on this page is not saved. It is lost when you leave.",
    leaveSavingTitle: "Leave while this is being saved?",
    leaveSavingText:
      "It may still be saved, but you will not see whether it worked. What you typed since is lost.",
    savingTitle: "This is being saved",
    savingText: "You can close this when the answer is there. It takes 30 seconds at most.",
    leave: "Leave",
    stay: "Stay",
    typeToConfirm: message<{ value: string }>("Type {{ value }} to confirm"),
    typedWrong: "This is not the same. Check it and try again.",
  },
  inputs,
  errors: {
    network: "The server could not be reached. Check your connection.",
    noAnswer: "The server did not answer in time.",
    unreadable:
      "The answer could not be read. If this network asks you to sign in to it, do that first.",
    signedOut: "Your session could not be confirmed.",
    forbidden: "You do not have permission. Ask whoever manages the groups.",
    notFound: "It does not exist, or was removed.",
    conflict: "It conflicts with something already saved.",
    changedMeanwhile: "This has changed since you opened it. Look at it again before you go on.",
    changedNotSent:
      "Nothing was sent, because this has changed. If it is still right, press the button again.",
    invalid: "Some of what you entered was not accepted.",
    tooMany: "Too many attempts.",
    unavailable: "The server is busy.",
    unexpected: "Something went wrong on our side.",
    unexpectedReference: message<{ reference: string }>(
      "Something went wrong on our side. Reference: {{ reference }}.",
    ),
    maybeSaved: "It may have been saved all the same. Check before you save it again.",
    notSent: "It was not saved, because another change was still being saved. Try again.",
    waitAMoment: "Try again in a moment.",
    waitSecond: message<{ count: string }>("Try again in {{ count }} second."),
    waitSeconds: message<{ count: string }>("Try again in {{ count }} seconds."),
    waitMinutes: message<{ count: string }>("Try again in {{ count }} minutes."),
    // The API's codes that mean the same everywhere (SHARED in lib/errors.ts).
    accountDisabled: "This account is disabled.",
    emailNotVerified: "Confirm your email address first. The link is in the email we sent you.",
    lastAdmin: "Nobody could manage the groups after this. Give somebody else that right first.",
  },
  auth: {
    signIn: "Sign in",
    email: "Email address",
    emailExample: "you@example.com",
    password: "Password",
    forgotPassword: "Forgot password?",
    wrong: "Email or password is wrong.",
    waitSeconds: message<{ count: string }>("Try again in {{ count }} s."),
    signInAgain: "Sign in again to continue.",
    typedIsGone: "What you had typed and not saved yet is gone, so nobody else can read it here.",
    disabled: "This account has been disabled, and you are signed out.",
    leftOpen:
      "You are signed out here, but the server did not answer, so this could not be confirmed. Try again before somebody else uses this browser.",
    signedOut: "You are signed out.",
  },
  notFound: {
    title: "Not found",
    home: "To the start",
  },
  catalog,
  access,
};
