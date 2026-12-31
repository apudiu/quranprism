import { message } from "@qp/ui";

/** The settings. */
export const texts = {
  title: "Settings",
  language: {
    title: "Language",
  },
  guest: {
    text: "You are not signed in. You do not need an account to listen.",
    signIn: "Sign in",
    signUp: "Create an account",
  },
  account: {
    title: "Account",
    unreachable: "Your account could not be reached.",
    failed: "Your account could not be shown.",
    name: "Name",
    email: "Email address",
    password: "Password",
    hidden: "Not shown",
    change: "Change",
    changeName: "Change your name",
    changeEmail: "Change the email address",
    changePassword: "Change the password",
    unconfirmed: "Not confirmed yet.",
    confirm: "Confirm it",
  },
  pending: {
    both: message<{ email: string }>(
      "Changing to {{ email }}. Open the links in the emails that we sent to both addresses.",
    ),
    one: message<{ email: string }>(
      "Changing to {{ email }}. Open the link in the email that we sent there.",
    ),
    keep: "Keep the old address",
    kept: "The address stays as it was",
    failed: "The change was not called off.",
  },
  name: {
    save: "Save",
    saved: "Name saved",
  },
  password: {
    text: "You are then signed out on your other devices, and stay signed in here.",
    save: "Save password",
    saved: "Password changed",
  },
  emails: {
    title: "Emails",
    text: "When to send you an email. What concerns the account itself, such as a new password, always comes.",
    shared: "Somebody shares a playlist with you",
    reciter: "A reciter in one of your playlists is no longer available",
    link: "The public link to one of your playlists is switched off",
    failed: "Your choices could not be shown.",
    notSaved: "Not saved.",
  },
  signOut: {
    title: "Sign out",
    here: "Sign out here",
    everywhere: "Sign out everywhere",
    failed: "You are still signed in.",
    askTitle: "Sign out on every device?",
    askText: "You are signed out here as well, and sign in again with your password.",
  },
};
