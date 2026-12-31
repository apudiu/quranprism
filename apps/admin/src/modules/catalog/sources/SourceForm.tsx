import {
  createSource,
  updateSource,
  type CreateSourceRequest,
  type SourceView,
  type UpdateSourceRequest,
} from "@qp/api-client";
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

import { useApiMutation } from "~/lib/api-mutation";
import { changesOf, isSlug, typed } from "~/lib/catalog/fields";
import { c } from "~/lib/catalog/text";

import { words } from "./messages.en";

const w = createTranslator(words);
const NEW = newRecord("source");
const codes: FormCodes = {
  slug_taken: { field: "slug", text: c("slugTaken") },
  source_purged: c("sourceDeleted"),
  // Somebody took the description away from an approved Source.
  criteria_not_met: { field: "description", text: w("noDescription") },
};
const KINDS = ["publisher", "institution", "university_press"] as const;

type Saved = { create: CreateSourceRequest } | { id: string; changes: UpdateSourceRequest };

/** Whether somebody typed a web address, and not only a name. The API judges it in full. */
function isAddress(text: string): boolean {
  if (!/^https?:\/\//i.test(text)) return false;
  return URL.canParse(text) && new URL(text).username === "";
}

/** A Source to propose, or what is said about the one that is given. */
export function SourceForm(props: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  source?: SourceView;
  onSaved: (source: SourceView) => void;
}): JSX.Element {
  // A page has the one or the other, from its start on.
  const isNew = untrack(() => props.source === undefined);
  const save = useApiMutation<Saved, SourceView>({
    mutationFn: (one) =>
      "create" in one ? createSource(one.create) : updateSource(one.id, one.changes),
    permission: isNew ? "source:create" : "source:update",
    onSuccess: (source) => {
      props.onOpenChange(false);
      props.onSaved(source);
    },
  });
  return (
    <Dialog
      open={props.open}
      onOpenChange={props.onOpenChange}
      title={isNew ? w("add") : w("edit")}
    >
      <Form
        record={props.source ?? NEW}
        save={save}
        codes={codes}
        check={(fields) => ({
          url: isAddress(typed(fields, "url")) ? undefined : w("urlWrong"),
          slug: !isNew || isSlug(typed(fields, "slug")) ? undefined : w("slugWrong"),
        })}
        onSubmit={(fields, record) => {
          const values = {
            name: typed(fields, "name"),
            kind: typed(fields, "kind") as SourceView["kind"],
            url: typed(fields, "url"),
            description: typed(fields, "description"),
          };
          if (!("name" in record)) {
            return save.mutate({ create: { ...values, slug: typed(fields, "slug") } });
          }
          const changes = changesOf<SourceView>(record, values);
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
          defaultValue={props.source?.name}
          dir="auto"
          maxlength={200}
          required
        />
        <Show when={isNew}>
          <Field
            name="slug"
            label={w("slug")}
            hint={w("slugHint")}
            autocapitalize="none"
            spellcheck="false"
            maxlength={80}
            required
          />
        </Show>
        <Field name="kind" label={w("kind")} required>
          {(control) => (
            <Select
              {...control}
              defaultValue={props.source?.kind}
              placeholder={props.source ? undefined : w("kind")}
              options={KINDS.map((value) => ({ value, label: c(`kinds.${value}`) }))}
            />
          )}
        </Field>
        <Field
          name="url"
          label={w("url")}
          hint={w("urlHint")}
          defaultValue={props.source?.url}
          inputmode="url"
          autocapitalize="none"
          spellcheck="false"
          maxlength={500}
          required
        />
        <Field name="description" label={w("description")} hint={w("descriptionHint")}>
          {(control) => (
            <TextArea
              {...control}
              dir="auto"
              defaultValue={props.source?.description ?? ""}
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
