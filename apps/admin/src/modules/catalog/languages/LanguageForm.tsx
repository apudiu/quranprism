import {
  createLanguage,
  updateLanguage,
  type CreateLanguageRequest,
  type LanguageView,
  type UpdateLanguageRequest,
} from "@qp/api-client";
import { createTranslator } from "@qp/ui";
import {
  Field,
  Form,
  FormActions,
  FormErrors,
  RadioGroup,
  SubmitButton,
  newRecord,
  type FormCodes,
} from "@qp/ui/form";
import { Button, Definition, DefinitionList } from "@qp/ui/foundation";
import { Dialog, showToast } from "@qp/ui/overlay";
import type { JSX } from "@solidjs/web";
import { Show } from "solid-js";

import { useApiMutation } from "~/lib/api-mutation";
import { changesOf, typed } from "~/lib/catalog/fields";

import { words } from "./messages.en";

const w = createTranslator(words);
const NEW = newRecord("language");
const codes: FormCodes = {
  language_exists: { field: "tag", text: w("exists") },
  arabic_is_fixed: { field: "direction", text: w("arabicDirection") },
};

type Saved = { create: CreateLanguageRequest } | { id: string; changes: UpdateLanguageRequest };

/** A new language, or the names and the direction of one. Each has a form of its own, and its own save. */
export function LanguageForm(props: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  isNew: boolean;
  language?: LanguageView;
}): JSX.Element {
  const save = useApiMutation<Saved, LanguageView>({
    mutationFn: (one) =>
      "create" in one ? createLanguage(one.create) : updateLanguage(one.id, one.changes),
    get permission() {
      return props.isNew ? "language:create" : "language:update";
    },
    onSuccess: () => {
      showToast(props.isNew ? w("created") : w("saved"));
      props.onOpenChange(false);
    },
  });
  return (
    <Dialog
      open={props.open}
      onOpenChange={props.onOpenChange}
      title={props.isNew ? w("add") : w("edit")}
    >
      <Form
        record={props.isNew ? NEW : props.language}
        save={save}
        codes={codes}
        onSubmit={(fields, record) => {
          const values = {
            name_english: typed(fields, "name_english"),
            name_native: typed(fields, "name_native"),
            direction: typed(fields, "direction") as LanguageView["direction"],
          };
          if (!("tag" in record)) {
            return save.mutate({ create: { ...values, tag: typed(fields, "tag") } });
          }
          const changes = changesOf<LanguageView>(record, values);
          if (Object.keys(changes).length > 0) return save.mutate({ id: record.id, changes });
          props.onOpenChange(false);
          return true;
        }}
        class="grid gap-4"
      >
        <FormErrors />
        <Field
          name="name_english"
          label={w("nameEnglish")}
          defaultValue={props.language?.name_english}
          maxlength={100}
          required
        />
        <Field
          name="name_native"
          label={w("nameNative")}
          hint={w("nameNativeHint")}
          defaultValue={props.language?.name_native}
          dir="auto"
          maxlength={100}
          required
        />
        <Show
          when={props.isNew}
          fallback={
            <DefinitionList>
              <Definition label={w("tag")}>{props.language?.tag}</Definition>
            </DefinitionList>
          }
        >
          <Field
            name="tag"
            label={w("tag")}
            hint={w("tagHint")}
            autocapitalize="none"
            spellcheck="false"
            maxlength={20}
            short
            required
          />
        </Show>
        <RadioGroup
          name="direction"
          label={w("direction")}
          defaultValue={props.language?.direction}
          options={[
            { value: "ltr", label: w("ltr") },
            { value: "rtl", label: w("rtl") },
          ]}
          required
        />
        <FormActions>
          <Button onClick={() => props.onOpenChange(false)}>{w("cancel")}</Button>
          <SubmitButton>{props.isNew ? w("create") : w("save")}</SubmitButton>
        </FormActions>
      </Form>
    </Dialog>
  );
}
