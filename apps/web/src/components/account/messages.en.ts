import { message } from "@qp/ui";

/** What the pages of an account say in common. */
export const texts = {
  fields: {
    email: "Email address",
    emailExample: "name@example.com",
    password: "Password",
    currentPassword: "Current password",
    newPassword: "New password",
    passwordHint: "At least 8 characters. A few words in a row are easy to remember.",
    passwordTooShort: "Use at least 8 characters.",
    passwordTooLong: "This password is too long.",
    passwordWrong: "This is not your current password.",
  },
  again: {
    send: "Send the email again",
    sent: "Sent. It can take a few minutes, so look in the spam folder as well.",
    failed: "The email was not sent.",
    inSeconds: {
      one: message<{ count: string }>("You can send it again in {{ count }} second."),
      other: message<{ count: string }>("You can send it again in {{ count }} seconds."),
    },
    inMinutes: {
      one: message<{ count: string }>("You can send it again in {{ count }} minute."),
      other: message<{ count: string }>("You can send it again in {{ count }} minutes."),
    },
  },
  unconfirmed: {
    title: "Confirm your email address first",
    text: message<{ email: string }>(
      "We sent an email to {{ email }}. Open the link in it, then come back here.",
    ),
    told: "Your email address is not confirmed yet. You can listen as usual. Some things wait until it is, such as changing your name.",
    confirm: "Confirm it now",
  },
  change: {
    title: "Change the email address",
    both: "We send a link to your old address and one to the new address. The change happens once both are confirmed.",
    one: "We send a link to the new address. The change happens once you open it.",
    new: "New email address",
    submit: "Send the link",
    sent: "Email sent",
    same: "This is your address already.",
    taken: "This address belongs to an account already.",
    invalid: "This address does not work. Check it for typing mistakes.",
  },
};
