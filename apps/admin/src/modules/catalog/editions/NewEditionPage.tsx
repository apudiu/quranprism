import {
  createEdition,
  getSource,
  getTranslator,
  type CreateEditionRequest,
  type EditionView,
} from "@qp/api-client";
import { useApiQuery } from "@qp/app/api-query";
import { createTranslator } from "@qp/ui";
import {
  Field,
  Form,
  FormActions,
  FormErrors,
  SubmitButton,
  newRecord,
  type FormCodes,
} from "@qp/ui/form";
import { Combobox, type Choice } from "@qp/ui/form/inputs";
import { Button } from "@qp/ui/foundation";
import { showToast } from "@qp/ui/overlay";
import { useLocation, useNavigate } from "@solidjs/router";
import { createMemo } from "solid-js";

import { Loaded } from "~/components/Loaded";
import { Page } from "~/components/Page";
import { useApiMutation } from "~/lib/api-mutation";
import { useSourceSearch, useTranslatorSearch } from "~/lib/catalog/choices";
import { isSlug, typed } from "~/lib/catalog/fields";
import { languageName } from "~/lib/catalog/language-name";
import { c } from "~/lib/catalog/text";

import { EditionFields, readEdition, wrongYear } from "./fields";
import { words } from "./messages.en";

const w = createTranslator(words);
const LIST = "/editions";
const codes: FormCodes = {
  slug_taken: { field: "slug", text: c("slugTaken") },
  source_purged: { field: "source_id", text: c("sourceDeleted") },
};

/** What the page before has chosen already: /editions/new?source=… */
interface Start {
  id: string;
  source: Choice | null;
  translator: Choice | null;
}

/** One translation as one publisher brought it out. It starts as a draft, which nobody gets. */
export default function NewEditionPage() {
  const location = useLocation();
  const navigate = useNavigate();
  const given = createMemo(() => {
    const params = new URLSearchParams(location.search);
    return { source: params.get("source") ?? "", translator: params.get("translator") ?? "" };
  });
  const start = useApiQuery<Start>(() => {
    // oxlint-disable-next-line solid/reactivity -- what is asked has to be what the key says
    const { source, translator } = given();
    return {
      queryKey: ["editions", "new", source, translator],
      queryFn: async ({ signal }) => {
        const [from, by] = await Promise.all([
          source ? getSource(source, { signal }) : null,
          translator ? getTranslator(translator, { signal }) : null,
        ]);
        return {
          id: `${source} ${translator}`,
          source: from && { value: from.id, label: from.name, detail: from.slug },
          translator: by && { value: by.id, label: by.name, detail: languageName(by.language) },
        };
      },
    };
  });
  const sources = useSourceSearch();
  const translators = useTranslatorSearch();
  const back = (): string =>
    given().source
      ? `/sources/${given().source}`
      : given().translator
        ? `/translators/${given().translator}`
        : LIST;
  const save = useApiMutation<CreateEditionRequest, EditionView>({
    mutationFn: (edition) => createEdition(edition),
    permission: "translator:create",
    onSuccess: (edition) => {
      showToast(w("created"));
      navigate(`${LIST}/${edition.id}`);
    },
  });
  return (
    <Page title={w("add")} back={{ href: LIST, label: w("back") }}>
      <Loaded query={start} back={<Button href={LIST}>{w("back")}</Button>}>
        {(preset) => (
          <Form
            record={newRecord("edition", preset().id)}
            save={save}
            codes={codes}
            check={(fields) => ({
              slug: isSlug(typed(fields, "slug")) ? undefined : w("slugWrong"),
              year: wrongYear(fields),
            })}
            onSubmit={(fields) =>
              save.mutate({
                source_id: typed(fields, "source_id"),
                translator_id: typed(fields, "translator_id"),
                slug: typed(fields, "slug"),
                ...readEdition(fields),
              })
            }
            class="form-long"
          >
            <FormErrors />
            <Field name="source_id" label={w("source")} hint={w("sourceHint")} required>
              {(control) => (
                <Combobox
                  {...control}
                  label={w("source")}
                  defaultChoice={preset().source}
                  {...sources}
                />
              )}
            </Field>
            <Field name="translator_id" label={w("translator")} hint={w("translatorHint")} required>
              {(control) => (
                <Combobox
                  {...control}
                  label={w("translator")}
                  defaultChoice={preset().translator}
                  {...translators}
                />
              )}
            </Field>
            <Field
              name="title"
              label={w("title")}
              hint={w("titleHint")}
              dir="auto"
              maxlength={300}
              required
            />
            <Field
              name="slug"
              label={w("slug")}
              hint={w("slugHint")}
              autocapitalize="none"
              spellcheck="false"
              maxlength={80}
              required
            />
            <EditionFields />
            <FormActions>
              <Button href={back()}>{w("cancel")}</Button>
              <SubmitButton>{w("create")}</SubmitButton>
            </FormActions>
          </Form>
        )}
      </Loaded>
    </Page>
  );
}
