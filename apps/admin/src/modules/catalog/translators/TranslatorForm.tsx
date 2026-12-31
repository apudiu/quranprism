import {
  createTranslator as addTranslator,
  listLanguages,
  updateTranslator,
  type CreateTranslatorRequest,
  type LanguageView,
  type TranslatorView,
  type UpdateTranslatorRequest,
} from "@qp/api-client";
import { useApiQuery } from "@qp/app/api-query";
import { createTranslator } from "@qp/ui";
import {
  Field,
  Form,
  FormActions,
  FormErrors,
  Select,
  SubmitButton,
  TextArea,
  newRecord,
  type FormCodes,
} from "@qp/ui/form";
import { Button } from "@qp/ui/foundation";
import { Dialog } from "@qp/ui/overlay";
import type { JSX } from "@solidjs/web";
import { Show, untrack } from "solid-js";

import { Loaded } from "~/components/Loaded";
import { useApiMutation } from "~/lib/api-mutation";
import { changesOf, typed } from "~/lib/catalog/fields";
import { LARGEST_PAGE, allOf } from "~/lib/pages";

import { words } from "./messages.en";

const w = createTranslator(words);
const NEW = newRecord("translator");
const codes: FormCodes = {
  translator_exists: { field: "name", text: w("exists") },
  arabic_has_no_translator: { field: "language_id", text: w("noArabic") },
};

type Saved = { create: CreateTranslatorRequest } | { id: string; changes: UpdateTranslatorRequest };

/** A new Translator, or the name and the text of the one that is given. */
export function TranslatorForm(props: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  translator?: TranslatorView;
  onSaved: (translator: TranslatorView) => void;
}): JSX.Element {
  // A page has the one or the other, from its start on.
  const isNew = untrack(() => props.translator === undefined);
  const save = useApiMutation<Saved, TranslatorView>({
    mutationFn: (one) =>
      "create" in one ? addTranslator(one.create) : updateTranslator(one.id, one.changes),
    permission: isNew ? "translator:create" : "translator:update",
    onSuccess: (translator) => {
      props.onOpenChange(false);
      props.onSaved(translator);
    },
  });
  return (
    <Dialog
      open={props.open}
      onOpenChange={props.onOpenChange}
      title={isNew ? w("add") : w("edit")}
    >
      <Form
        record={props.translator ?? NEW}
        save={save}
        codes={codes}
        onSubmit={(fields, record) => {
          const values = { name: typed(fields, "name"), bio: typed(fields, "bio") };
          if (!("name" in record)) {
            return save.mutate({
              create: { ...values, language_id: typed(fields, "language_id") },
            });
          }
          const changes = changesOf<TranslatorView>(record, values);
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
          hint={w("nameHint")}
          defaultValue={props.translator?.name}
          dir="auto"
          maxlength={200}
          required
        />
        <Show when={isNew}>
          <LanguageField />
        </Show>
        <Field name="bio" label={w("bio")} hint={w("bioHint")}>
          {(control) => (
            <TextArea
              {...control}
              dir="auto"
              defaultValue={props.translator?.bio ?? ""}
              maxlength={4000}
            />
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

function LanguageField(): JSX.Element {
  const languages = useApiQuery<LanguageView[]>(() => ({
    queryKey: ["languages", "to-choose"],
    queryFn: ({ signal }) =>
      allOf((offset) =>
        listLanguages({ limit: LARGEST_PAGE, offset, disabled: "false" }, { signal }),
      ),
  }));
  return (
    <Loaded query={languages}>
      {(all) => (
        <Field name="language_id" label={w("language")} hint={w("languageHint")} required>
          {(control) => (
            <Select
              {...control}
              placeholder={w("chooseLanguage")}
              options={all()
                // Arabic is what is translated.
                .filter((one) => one.tag !== "ar")
                .map((one) => ({
                  value: one.id,
                  label: one.name_english,
                  detail: one.name_native,
                }))}
            />
          )}
        </Field>
      )}
    </Loaded>
  );
}
