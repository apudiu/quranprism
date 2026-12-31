import { message } from "@qp/ui";

/** Signing up, signing in, and a forgotten password. */
export const texts = {
  signUp: {
    title: "Create an account",
    listening: "You do not need an account to listen.",
    with: "With an account you have, on each of your devices:",
    playlists: "your playlists",
    bookmarks: "your bookmarks",
    history: "where you stopped listening",
    settings: "your language and settings",
    name: "Name",
    nameHint: "What we call you in the app and in emails.",
    emailHint: "We send you an email with a link to confirm it.",
    agree: "I am at least 16 years old and accept the terms of use and the privacy policy",
    agreeFirst: "Tick this to create an account.",
    submit: "Create account",
    taken:
      "There is an account with this address already. Sign in, or choose a new password if you forgot yours.",
    invalidEmail: "This address does not work. Check it for typing mistakes.",
    have: "Do you have an account?",
  },
  signIn: {
    title: "Sign in",
    submit: "Sign in",
    wrong: "The email address or the password is wrong.",
    locked:
      "Too many wrong passwords. For safety, signing in has to wait a while. With a new password you can sign in at once.",
    forgot: "Forgot your password?",
    none: "No account yet?",
    create: "Create one",
  },
  forgot: {
    title: "Choose a new password",
    text: "Enter the email address of your account. We send you a link to choose a new password.",
    submit: "Send the link",
    sentTitle: "Look in your email",
    sent: message<{ email: string }>(
      "If there is an account for {{ email }}, an email is on its way. The link in it works for one hour.",
    ),
    sentHint: "No email after a few minutes? Look in the spam folder, and check the address above.",
    another: "Use another address",
  },
};
