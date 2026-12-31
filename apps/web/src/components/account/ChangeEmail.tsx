import { changeEmail, type Me } from "@qp/api-client";
import { useApiMutation } from "@qp/app/api-mutation";
import { Form, FormActions, FormErrors, SubmitButton } from "@qp/ui/form";
import { Dialog, showToast } from "@qp/ui/overlay";
import type { JSX } from "@solidjs/web";

import { mailWasSent } from "~/components/account/SendAgain";
import { EmailField, PasswordField, typed } from "~/components/account/fields";
import { words as w } from "~/components/account/words";

/**
 * Asks for another address (ACC-6). A confirmed account changes over once both addresses have agreed;
 * one that is not confirmed yet needs only the new one (S51).
 */
export function ChangeEmail(props: {
  person: Me;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}): JSX.Element {
  const save = useApiMutation<{ new_email: string; current_password: string }, unknown>({
    mutationFn: (one) => changeEmail(one),
    onSuccess: () => {
      mailWasSent();
      props.onOpenChange(false);
      showToast(w("change.sent"));
    },
  });
  return (
    <Dialog
      open={props.open}
      onOpenChange={props.onOpenChange}
      title={w("change.title")}
      description={props.person.email_verified_at ? w("change.both") : w("change.one")}
    >
      <Form
        record={props.person}
        save={save}
        onSubmit={(fields) =>
          save.mutate({
            new_email: typed(fields, "new_email").trim(),
            current_password: typed(fields, "current_password"),
          })
        }
        codes={{
          same_email: { field: "new_email", text: w("change.same") },
          email_taken: { field: "new_email", text: w("change.taken") },
          invalid_email: { field: "new_email", text: w("change.invalid") },
          password_mismatch: { field: "current_password", text: w("fields.passwordWrong") },
        }}
        class="grid gap-4"
      >
        <FormErrors />
        <EmailField name="new_email" label={w("change.new")} autocomplete="email" />
        <PasswordField name="current_password" label={w("fields.currentPassword")} />
        <FormActions>
          <SubmitButton>{w("change.submit")}</SubmitButton>
        </FormActions>
      </Form>
    </Dialog>
  );
}
