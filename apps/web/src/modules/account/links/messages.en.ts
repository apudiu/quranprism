import { message } from "@qp/ui";

/** The pages that the links in our mails lead to. */
export const texts = {
  late: "Part of this page may not have arrived. Reload it: the link in the email still works.",
  verify: {
    title: "Confirm your email address",
    text: "One more step: press the button, and your address is confirmed.",
    confirm: "Confirm address",
    failed: "The address was not confirmed.",
    doneTitle: "Your address is confirmed",
    done: "Thank you. There is nothing left to do.",
    already:
      "This link was used already, and your address is confirmed. There is nothing left to do.",
    sentTitle: "Look in your email",
    sent: message<{ email: string }>(
      "We sent an email to {{ email }}. Open the link in it to confirm your address. It works for 24 hours.",
    ),
    sentHint: "No email after a few minutes? Look in the spam folder.",
    wrongAddress: "The address is wrong",
    meanwhile: "You can listen in the meantime.",
    guest:
      "We sent you an email when you created your account. Open the link in it to confirm your address.",
  },
  sendTo: {
    text: "If you need a new email, enter your address here.",
    submit: "Send a new email",
    sent: message<{ email: string }>(
      "If an account with the address {{ email }} is waiting to be confirmed, an email is on its way. Look in the spam folder as well.",
    ),
    another: "Use another address",
    invalid: "This address does not work. Check it for typing mistakes.",
    confirmed: "Is your address confirmed already?",
  },
  reset: {
    title: "Choose a new password",
    text: "You are then signed out on every device, and sign in with the new password.",
    submit: "Save password",
    doneTitle: "Your new password is saved",
    done: "That account is signed out on every device. Sign in to it with the new password.",
    none: "To choose a new password you need a link from us. We send it to your email address.",
    again: "Get a link",
  },
  change: {
    title: "Confirm the change of address",
    text: "Press the button if you want to change the email address of your account.",
    confirm: "Confirm change",
    failed: "The change was not confirmed.",
    taken: "Another account uses this address by now. Your address stays as it is.",
    doneTitle: "The address is changed",
    done: "From now on, use the new address to sign in.",
    halfTitle: "One more confirmation",
    half: "This address has agreed. Now open the link in the email that we sent to the other address.",
    none: "You change your email address in the settings.",
    settings: "Open the settings",
  },
  dead: {
    title: "This link does not work any more",
    verify:
      "It was used already, or it is older than 24 hours. If we sent you several emails, only the link in the last one works.",
    reset:
      "It was used already, or it is older than one hour. If we sent you several emails, only the link in the last one works.",
    change:
      "It was used already, it is older than 24 hours, or the change was called off. The settings show which address your account has.",
  },
  goOn: {
    otherAccount: message<{ email: string }>(
      "The link was for another account. Here you are signed in as {{ email }}.",
    ),
    signIn: "Sign in",
    listen: "Go to the Surahs",
  },
};
