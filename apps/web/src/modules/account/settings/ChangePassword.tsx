import { changePassword, type Me } from "@qp/api-client";
import { useApiMutation } from "@qp/app/api-mutation";
import { Form, FormActions, FormErrors, SubmitButton } from "@qp/ui/form";
import { Dialog, showToast } from "@qp/ui/overlay";
import type { JSX } from "@solidjs/web";

import {
  NewPasswordField,
  PasswordField,
  passwordProblem,
  typed,
} from "~/components/account/fields";
import { words as w } from "~/components/account/words";

import { t } from "./words";

/** Another password. It ends the sessions on every other device, and this one goes on. */
export function ChangePassword(props: {
  person: Me;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}): JSX.Element {
  const save = useApiMutation<{ current_password: string; new_password: string }, unknown>({
    mutationFn: (one) => changePassword(one),
    onSuccess: () => {
      props.onOpenChange(false);
      showToast(t("password.saved"));
    },
  });
  return (
    <Dialog
      open={props.open}
      onOpenChange={props.onOpenChange}
      title={t("account.changePassword")}
      description={t("password.text")}
    >
      <Form
        record={props.person}
        save={save}
        onSubmit={(fields) =>
          save.mutate({
            current_password: typed(fields, "current_password"),
            new_password: typed(fields, "new_password"),
          })
        }
        check={(fields) => ({ new_password: passwordProblem(typed(fields, "new_password")) })}
        codes={{
          password_mismatch: { field: "current_password", text: w("fields.passwordWrong") },
          password_too_short: { field: "new_password", text: w("fields.passwordTooShort") },
          password_too_long: { field: "new_password", text: w("fields.passwordTooLong") },
        }}
        class="grid gap-4"
      >
        <FormErrors />
        {/* Tells a password manager whose password it is, or it keeps the new one beside the old. */}
        <input
          type="text"
          autocomplete="username"
          defaultValue={props.person.email}
          readonly
          hidden
        />
        <PasswordField name="current_password" label={w("fields.currentPassword")} />
        <NewPasswordField name="new_password" label={w("fields.newPassword")} />
        <FormActions>
          <SubmitButton>{t("password.save")}</SubmitButton>
        </FormActions>
      </Form>
    </Dialog>
  );
}
