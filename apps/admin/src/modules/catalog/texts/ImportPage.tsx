import {
  ApiError,
  getEdition,
  importText,
  uploadTextMapping,
  type EditionView,
  type ImportTextParams,
  type ImportedText,
  type TextMapping,
} from "@qp/api-client";
import { useApiQuery } from "@qp/app/api-query";
import { createTranslator } from "@qp/ui";
import { Note } from "@qp/ui/feedback";
import {
  Field,
  Form,
  FormActions,
  FormErrors,
  SubmitButton,
  newRecord,
  type FormCodes,
} from "@qp/ui/form";
import { DateInput, FileInput, readDate } from "@qp/ui/form/inputs";
import { Button } from "@qp/ui/foundation";
import { showToast } from "@qp/ui/overlay";
import { useNavigate, useParams } from "@solidjs/router";
import type { JSX } from "@solidjs/web";
import { For, Show, createSignal, untrack } from "solid-js";

import { AppLink } from "~/components/AppLink";
import { ErrorNotice } from "~/components/ErrorNotice";
import { Loaded } from "~/components/Loaded";
import { Page } from "~/components/Page";
import { useMay } from "~/lib/account";
import { useApiMutation } from "~/lib/api-mutation";
import { useSourceOf } from "~/lib/catalog/ground";
import { c } from "~/lib/catalog/text";

import { words } from "./messages.en";

const w = createTranslator(words);
const LARGEST_TEXT = 20 << 20;
const LARGEST_MAPPING = 1 << 20;

const codes: FormCodes = {
  text_too_large: { field: "file", text: w("textTooLarge") },
  text_empty: { field: "file", text: w("textEmpty") },
  upload_broken: w("uploadBroken"),
  files_unavailable: w("filesUnavailable"),
  wrong_state: w("editionState"),
  source_purged: w("noImport"),
  mapping_missing: { field: "mapping", text: w("mappingMissing") },
};

const today = (): string => new Date().toISOString().slice(0, 10);

/** A file of a publisher becomes a text of its Edition (TRA-10). */
export default function ImportPage() {
  const params = useParams<{ id: string }>();
  const may = useMay();
  const edition = useApiQuery<EditionView>(() => {
    const { id } = params;
    return { queryKey: ["editions", id], queryFn: ({ signal }) => getEdition(id, { signal }) };
  });
  const source = useSourceOf(() => (may("source:view") ? edition.data?.source_id : undefined));
  const back = (): string => `/editions/${params.id}`;
  return (
    <Page
      title={w("importTitle")}
      meta={<Show when={edition.data}>{(data) => <bdi>{data().title}</bdi>}</Show>}
      back={{ href: back(), label: w("toEdition") }}
    >
      <Loaded query={edition} back={<Button href="/editions">{w("toEditions")}</Button>}>
        {(data) => (
          <Show
            when={!source.data?.purge_asked_at}
            fallback={<Note tone="attn">{w("noImport")}</Note>}
          >
            <ImportForm edition={data()} back={back()} />
          </Show>
        )}
      </Loaded>
    </Page>
  );
}

function ImportForm(props: { edition: EditionView; back: string }): JSX.Element {
  const navigate = useNavigate();
  const needsMapping = (): boolean => props.edition.numbering === "other";
  const [chosen, setChosen] = createSignal<File>();
  const [mapping, setMapping] = createSignal<string>();
  const [already, setAlready] = createSignal<string>();
  const check = useApiMutation<{ edition: string; file: File }, TextMapping>({
    mutationFn: ({ edition, file }) => uploadTextMapping(edition, file),
    permission: "edition:import_text",
    onSuccess: (made) => void setMapping(made.mapping),
  });
  const pickMapping = (file: File | undefined): unknown => {
    setMapping(undefined);
    return file && check.mutate({ edition: props.edition.id, file });
  };
  const wrongLines = (): readonly { field: string; message: string }[] | undefined => {
    const { error } = check;
    return error instanceof ApiError && error.code === "mapping_unusable"
      ? error.fields
      : undefined;
  };
  const save = useApiMutation<
    { edition: string; file: File; asked: ImportTextParams },
    ImportedText
  >({
    mutationFn: ({ edition, file, asked }) => importText(edition, file, asked),
    permission: "edition:import_text",
    onSuccess: ({ text_version, already_there }) => {
      if (already_there) return void setAlready(text_version.id);
      showToast(c("texts.working.importing"));
      navigate(`/texts/${text_version.id}`);
    },
  });
  /** What the publisher calls it, to the last letter. */
  const said = (fields: FormData, name: string): string | undefined => {
    const value = String(fields.get(name) ?? "");
    return value.trim() ? value : undefined;
  };
  return (
    <>
      <p class="mb-6 max-w-prose text-ink-2">{w("importIntro")}</p>
      <Form
        record={newRecord("text", props.edition.id)}
        save={save}
        codes={codes}
        check={(fields) => ({
          mapping:
            needsMapping() && untrack(mapping) === undefined ? w("mappingNeeded") : undefined,
          retrieved_on:
            (readDate(fields, "retrieved_on") ?? "") > today() ? w("retrievedFuture") : undefined,
        })}
        onSubmit={(fields) => {
          setAlready(undefined);
          const file = untrack(chosen);
          if (!file) return false;
          return save.mutate({
            edition: props.edition.id,
            file,
            asked: {
              retrieved_on: readDate(fields, "retrieved_on") ?? "",
              version: said(fields, "version"),
              released_on: readDate(fields, "released_on") ?? undefined,
              mapping: needsMapping() ? untrack(mapping) : undefined,
            },
          });
        }}
        class="form-long"
      >
        <FormErrors />
        <Show when={needsMapping()}>
          <div class="max-w-114">
            <Field name="mapping" label={w("mapping")} hint={w("mappingHint")} required>
              {(control) => (
                <FileInput
                  {...control}
                  accept=".csv"
                  maxBytes={LARGEST_MAPPING}
                  busy={check.isPending}
                  problem={wrongLines() ? w("mappingWrong") : undefined}
                  onPick={pickMapping}
                />
              )}
            </Field>
            <Show when={wrongLines()}>
              {(lines) => (
                <ul class="mt-2 list-disc ps-5 text-small text-danger">
                  <For each={lines()}>
                    {(one) => (
                      <li>
                        {/* What is missing stands in no line, and the API calls that line 0. */}
                        <bdi>
                          {one.field === "line 0" ? one.message : `${one.field}: ${one.message}`}
                        </bdi>
                      </li>
                    )}
                  </For>
                </ul>
              )}
            </Show>
            <Show when={!wrongLines() && check.error}>
              {(error) => (
                <div class="mt-2">
                  <ErrorNotice message={w("mappingFailed")} error={error()} />
                </div>
              )}
            </Show>
            <Show when={mapping()}>
              <p role="status" class="mt-2 text-small text-ink-2">
                {w("mappingTaken")}
              </p>
            </Show>
          </div>
        </Show>
        <div class="max-w-114">
          <Field name="file" label={w("file")} hint={w("fileHint")} required>
            {(control) => (
              <FileInput
                {...control}
                accept=".csv,.xml"
                maxBytes={LARGEST_TEXT}
                busy={save.isPending}
                onPick={(file) => {
                  setAlready(undefined);
                  setChosen(file);
                }}
              />
            )}
          </Field>
        </div>
        <Field name="retrieved_on" label={w("retrieved")} hint={w("retrievedHint")} required>
          {(control) => <DateInput {...control} max={today()} />}
        </Field>
        <Field
          name="version"
          label={w("version")}
          hint={w("versionHint")}
          dir="auto"
          autocapitalize="none"
          spellcheck="false"
          maxlength={60}
        />
        <Field name="released_on" label={w("released")} hint={w("releasedHint")}>
          {(control) => <DateInput {...control} />}
        </Field>
        <p class="text-small text-ink-2">{w("uploadNote")}</p>
        <Show when={already()}>
          {(id) => (
            <Note tone="info" role="status">
              {w("already")}{" "}
              <AppLink href={`/texts/${id()}`} inText>
                {w("toThatText")}
              </AppLink>
            </Note>
          )}
        </Show>
        <FormActions>
          <Button href={props.back}>{w("cancel")}</Button>
          <SubmitButton>{w("importAction")}</SubmitButton>
        </FormActions>
      </Form>
    </>
  );
}
