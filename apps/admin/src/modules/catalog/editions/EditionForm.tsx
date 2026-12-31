import { updateEdition, type EditionView, type UpdateEditionRequest } from "@qp/api-client";
import { createTranslator } from "@qp/ui";
import { Field, Form, FormActions, FormErrors, SubmitButton } from "@qp/ui/form";
import { Button } from "@qp/ui/foundation";
import { Dialog, showToast } from "@qp/ui/overlay";
import type { JSX } from "@solidjs/web";

import { useApiMutation } from "~/lib/api-mutation";
import { changesOf } from "~/lib/catalog/fields";
import { c } from "~/lib/catalog/text";

import { EditionFields, readEdition, wrongYear } from "./fields";
import { words } from "./messages.en";

const w = createTranslator(words);
const codes = { source_purged: c("sourceDeleted") };

/** What is said about an Edition. What it is (its Source, its Translator, its short name) stays. */
export function EditionForm(props: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  edition: EditionView;
}): JSX.Element {
  const save = useApiMutation<{ id: string; changes: UpdateEditionRequest }, EditionView>({
    mutationFn: ({ id, changes }) => updateEdition(id, changes),
    permission: "translator:update",
    onSuccess: () => {
      props.onOpenChange(false);
      showToast(w("saved"));
    },
  });
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange} title={w("edit")}>
      <Form
        record={props.edition}
        save={save}
        codes={codes}
        check={(fields) => ({ year: wrongYear(fields) })}
        onSubmit={(fields, record) => {
          const { year, ...values } = readEdition(fields);
          const changes: UpdateEditionRequest = {
            ...changesOf<Omit<EditionView, "year">>(record, values),
            ...(year === (record.year ?? 0) ? {} : { year }),
          };
          if (Object.keys(changes).length > 0) return save.mutate({ id: record.id, changes });
          props.onOpenChange(false);
          return true;
        }}
        class="grid gap-4"
      >
        <FormErrors />
        <Field
          name="title"
          label={w("title")}
          hint={w("titleHint")}
          defaultValue={props.edition.title}
          dir="auto"
          maxlength={300}
          required
        />
        <EditionFields edition={props.edition} />
        <FormActions>
          <Button onClick={() => props.onOpenChange(false)}>{w("cancel")}</Button>
          <SubmitButton>{w("save")}</SubmitButton>
        </FormActions>
      </Form>
    </Dialog>
  );
}
