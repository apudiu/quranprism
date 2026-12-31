import { updateMe, type Me } from "@qp/api-client";
import { useApiMutation } from "@qp/app/api-mutation";
import { Field, Form, FormActions, FormErrors, SubmitButton } from "@qp/ui/form";
import { Dialog, showToast } from "@qp/ui/overlay";
import type { JSX } from "@solidjs/web";
import { Show } from "solid-js";

import { NeedsConfirmed } from "~/components/account/NeedsConfirmed";
import { typed } from "~/components/account/fields";

import { t } from "./words";

/** The name, which waits until the address is confirmed (ACC-2). */
export function ChangeName(props: {
  person: Me;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}): JSX.Element {
  const save = useApiMutation<string, unknown>({
    mutationFn: (name) => updateMe({ name }),
    onSuccess: () => {
      props.onOpenChange(false);
      showToast(t("name.saved"));
    },
  });
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange} title={t("account.changeName")}>
      <Show when={props.person.email_verified_at} fallback={<NeedsConfirmed />}>
        <Form
          record={props.person}
          save={save}
          onSubmit={(fields) => save.mutate(typed(fields, "name").trim())}
          class="grid gap-4"
        >
          <FormErrors />
          <Field
            name="name"
            label={t("account.name")}
            autocomplete="name"
            maxlength={100}
            required
            dir="auto"
            controlClass="from-page-edge"
            defaultValue={props.person.name}
          />
          <FormActions>
            <SubmitButton>{t("name.save")}</SubmitButton>
          </FormActions>
        </Form>
      </Show>
    </Dialog>
  );
}
