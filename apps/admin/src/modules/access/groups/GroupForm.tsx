import { createGroup, updateGroup, type GroupView } from "@qp/api-client";
import { createTranslator } from "@qp/ui";
import {
  Field,
  Form,
  FormActions,
  FormErrors,
  SubmitButton,
  TextArea,
  newRecord,
  type FormCodes,
} from "@qp/ui/form";
import { Button } from "@qp/ui/foundation";
import { Dialog } from "@qp/ui/overlay";
import { untrack } from "solid-js";

import { useApiMutation } from "~/lib/api-mutation";

import { words } from "./messages.en";

const w = createTranslator(words);
const NEW = newRecord("group");
const codes: FormCodes = { group_name_taken: { field: "name", text: w("nameTaken") } };

interface Values {
  name: string;
  description: string;
}

/** A new group, or the name and the description of the one that is given. */
export function GroupForm(props: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  group?: GroupView;
  onSaved: (group: GroupView) => void;
}) {
  // A page has the one or the other, from its start on.
  const isNew = untrack(() => props.group === undefined);
  const save = useApiMutation<Values & { id?: string }, GroupView>({
    // An empty description is sent as well, or it could not be taken away.
    mutationFn: ({ id, ...values }) => (id ? updateGroup(id, values) : createGroup(values)),
    permission: isNew ? "group:create" : "group:update",
    onSuccess: (group) => {
      props.onOpenChange(false);
      props.onSaved(group);
    },
  });
  const text = (fields: FormData, name: string): string => {
    const value = fields.get(name);
    return typeof value === "string" ? value.trim() : "";
  };
  return (
    <Dialog
      open={props.open}
      onOpenChange={props.onOpenChange}
      title={isNew ? w("newGroup") : w("edit")}
    >
      <Form
        record={props.group ?? NEW}
        save={save}
        codes={codes}
        onSubmit={(fields, record) =>
          save.mutate({
            id: "name" in record ? record.id : undefined,
            name: text(fields, "name"),
            description: text(fields, "description"),
          })
        }
        class="grid gap-4"
      >
        <FormErrors />
        <Field
          name="name"
          label={w("name")}
          defaultValue={props.group?.name}
          maxlength={100}
          required
        />
        <Field name="description" label={w("description")} hint={w("descriptionHint")}>
          {(control) => (
            <TextArea {...control} defaultValue={props.group?.description ?? ""} maxlength={1000} />
          )}
        </Field>
        <FormActions>
          <Button onClick={() => props.onOpenChange(false)}>{w("cancel")}</Button>
          <SubmitButton>{isNew ? w("create") : w("save")}</SubmitButton>
        </FormActions>
      </Form>
    </Dialog>
  );
}
