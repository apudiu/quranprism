import { Field, PasswordInput } from "@qp/ui/form";
import type { JSX } from "@solidjs/web";

import { words as w } from "~/components/account/words";

/** What somebody typed there, as they typed it. */
export function typed(fields: FormData, name: string): string {
  const value = fields.get(name);
  return typeof value === "string" ? value : "";
}

/** The API counts letters for the shortest password, and bytes for the longest. */
export function passwordProblem(password: string): string | undefined {
  if (password === "") return undefined;
  if ([...password].length < 8) return w("fields.passwordTooShort");
  // One letter of Persian has two bytes, one of Bangla or Chinese has three.
  if (new TextEncoder().encode(password).length > 72) return w("fields.passwordTooLong");
  return undefined;
}

export function EmailField(props: {
  name?: string;
  label?: string;
  hint?: string;
  /** username where a password goes with it, so that a password manager keeps both together. */
  autocomplete: "username" | "email";
  autofocus?: boolean;
}): JSX.Element {
  return (
    <Field
      name={props.name ?? "email"}
      label={props.label ?? w("fields.email")}
      hint={props.hint}
      type="email"
      inputmode="email"
      autocapitalize="none"
      spellcheck="false"
      autocomplete={props.autocomplete}
      autofocus={props.autofocus}
      required
      // An address runs from left to right in every language, and stands where the page begins.
      dir="ltr"
      controlClass="from-page-edge"
      placeholder={w("fields.emailExample")}
    />
  );
}

/** The password that somebody has. */
export function PasswordField(props: { name: string; label: string }): JSX.Element {
  return (
    <Field name={props.name} label={props.label} autocomplete="current-password" required secret>
      {(control) => <PasswordInput {...control} />}
    </Field>
  );
}

/** One that somebody makes up. */
export function NewPasswordField(props: { name: string; label: string }): JSX.Element {
  return (
    <Field
      name={props.name}
      label={props.label}
      hint={w("fields.passwordHint")}
      autocomplete="new-password"
      required
      secret
    >
      {(control) => <PasswordInput {...control} />}
    </Field>
  );
}
