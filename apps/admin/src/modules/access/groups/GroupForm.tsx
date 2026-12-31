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

interface Change {
  id: string;
  changes: Partial<Values>;
}

/**
 * Only what was changed: a colleague may have changed the rest since the page read it, and it would
 * be taken back without a word. An empty description counts, or it could not be taken away.
 */
function changesOf(group: GroupView, now: Values): Partial<Values> {
  return {
    ...(now.name === group.name ? {} : { name: now.name }),
    ...(now.description === (group.description ?? "") ? {} : { description: now.description }),
  };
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
  const save = useApiMutation<{ values: Values } | Change, GroupView>({
    mutationFn: (one) =>
      "changes" in one ? updateGroup(one.id, one.changes) : createGroup(one.values),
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
        onSubmit={(fields, record) => {
          const values = { name: text(fields, "name"), description: text(fields, "description") };
          if (!("name" in record)) return save.mutate({ values });
          const changes = changesOf(record, values);
          if (Object.keys(changes).length > 0) return save.mutate({ id: record.id, changes });
          props.onOpenChange(false);
          return true;
        }}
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
