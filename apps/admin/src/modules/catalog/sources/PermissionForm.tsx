import {
  ApiError,
  createPermissionRecord,
  uploadPermissionDocument,
  type CreatePermissionRecordRequest,
  type EditionView,
  type PermissionDocument,
  type PermissionRecordView,
  type SourceView,
} from "@qp/api-client";
import { UnclearSaveError } from "@qp/app/save-errors";
import { createTranslator } from "@qp/ui";
import { Note } from "@qp/ui/feedback";
import {
  Checkbox,
  CheckboxGroup,
  Field,
  Form,
  FormActions,
  FormErrors,
  RadioGroup,
  SubmitButton,
  TextArea,
  newRecord,
  type FormCodes,
} from "@qp/ui/form";
import {
  ChooseSeveral,
  DateRangeInput,
  FileInput,
  SelectSeveral,
  readDate,
} from "@qp/ui/form/inputs";
import { Button, formatBytes, formatDate } from "@qp/ui/foundation";
import { Dialog, showToast } from "@qp/ui/overlay";
import { useNavigate } from "@solidjs/router";
import type { JSX } from "@solidjs/web";
import { Show, createSignal, onCleanup, untrack } from "solid-js";

import { AppLink } from "~/components/AppLink";
import { ErrorNotice } from "~/components/ErrorNotice";
import { useApiMutation } from "~/lib/api-mutation";
import { USES, barrierOf, dayBefore, lastDayOf, whereOf, type Use } from "~/lib/catalog/allowed";
import { COUNTRIES } from "~/lib/catalog/countries";
import { typed } from "~/lib/catalog/fields";
import { useUtcDay } from "~/lib/catalog/queries";
import { c, daysText, scopeText, whereText } from "~/lib/catalog/text";
import { LOCALE } from "~/lib/i18n";

import { Terms } from "./Terms";
import { words } from "./messages.en";

const w = createTranslator(words);

/** What the API takes: checked there by what is in the file, and not by its name. */
const KINDS = ".pdf,.jpg,.jpeg,.png,.eml";
const LARGEST = 20_000_000;

const codes: FormCodes = {
  permission_followed_already: w("followedAlready"),
  document_missing: { field: "document", text: w("documentMissing") },
  source_purged: c("sourceDeleted"),
};

/** What is wrong with the file itself: only another one helps. */
const REFUSED: Record<string, string> = {
  document_too_large: w("documentTooLarge"),
  document_unusable: w("documentUnusable"),
};

interface Draft {
  body: CreatePermissionRecordRequest;
  bytes: number;
}

/**
 * One question after another, the document first: everything else is read from it. Before anything
 * is saved all of it is shown once more, because nothing of it can be changed afterwards.
 */
export function PermissionForm(props: {
  source: SourceView;
  /** undefined when this person may not see them. */
  editions: readonly EditionView[] | undefined;
  /** The one that somebody came from. */
  edition: string | null;
  follows: PermissionRecordView | undefined;
  /** Its id; "" when it follows none. */
  followsId: string;
  records: readonly PermissionRecordView[];
  home: string;
}): JSX.Element {
  const navigate = useNavigate();
  const isOfEdition = untrack(
    () => props.editions?.some((one) => one.id === props.edition) === true,
  );
  const [scope, setScope] = createSignal(isOfEdition ? "some" : "");
  const [place, setPlace] = createSignal("");

  // The document is uploaded when it is chosen: what is wrong with it is told at once.
  const [stored, setStored] = createSignal<{ file: File; document: PermissionDocument }>();
  const [chosen, setChosen] = createSignal<File>();
  const upload = useApiMutation<{ source: string; file: File }, PermissionDocument>({
    mutationFn: ({ source, file }) => uploadPermissionDocument(source, file),
    permission: "source:update",
    onSuccess: (document, { file }) => setStored({ file, document }),
  });
  const send = (source: string, file: File): Promise<boolean> => upload.mutate({ source, file });
  const pick = (file: File | undefined): Promise<boolean> | undefined => {
    upload.reset();
    setStored(undefined);
    setChosen(file);
    return file && send(props.source.id, file);
  };
  const refused = (): string | undefined =>
    upload.error instanceof ApiError ? REFUSED[upload.error.code] : undefined;

  const save = useApiMutation<
    { source: string; body: CreatePermissionRecordRequest },
    PermissionRecordView
  >({
    mutationFn: ({ source, body }) => createPermissionRecord(source, body),
    permission: "source:update",
    onSuccess: () => {
      showToast(w("permissionSaved"));
      navigate(props.home);
    },
  });

  const [draft, setDraft] = createSignal<Draft>();
  const [isReviewing, setReviewing] = createSignal(false);
  let answer: ((is: boolean) => void) | undefined;
  const reply = (is: boolean): void => {
    setReviewing(false);
    answer?.(is);
    answer = undefined;
  };
  onCleanup(() => answer?.(false));
  const review = (what: Draft): Promise<boolean> => {
    setDraft(what);
    setReviewing(true);
    return new Promise((resolve) => (answer = resolve));
  };

  const read = (fields: FormData, document: PermissionDocument, file: File): Draft => ({
    bytes: document.bytes,
    body: {
      ...(props.followsId ? { follows_id: props.followsId } : {}),
      document: document.document,
      document_name: file.name,
      uses: USES.filter((use) => fields.getAll("uses").includes(use)),
      whole_source: fields.get("whole_source") === "all",
      ...(fields.get("whole_source") === "all"
        ? {}
        : { edition_ids: fields.getAll("edition_ids").map(String) }),
      worldwide: fields.get("worldwide") === "all",
      ...(fields.get("worldwide") === "all"
        ? {}
        : { countries: fields.getAll("countries").map(String) }),
      valid_from: readDate(fields, "valid_from") ?? "",
      valid_until: readDate(fields, "valid_until"),
      only_while_text_is_latest: fields.has("only_while_text_is_latest"),
      credit: typed(fields, "credit"),
      update_duties: typed(fields, "update_duties"),
    },
  });

  const submit = async (fields: FormData, source: string): Promise<boolean> => {
    const file = untrack(chosen);
    if (!file) return false;
    // Not when it was chosen, as the network was away then, or it is gone from the store since.
    if (untrack(stored)?.file !== file && !(await send(source, file))) return false;
    const document = untrack(stored)?.document;
    if (!document) return false;
    const ready = untrack(() => read(fields, document, file));
    if (!(await review(ready))) return false;
    const isSaved = await save.mutate({ source, body: ready.body });
    const { error } = untrack(() => ({ error: save.error }));
    if (error instanceof ApiError && error.code === "document_missing") setStored(undefined);
    return isSaved;
  };

  const heading = (text: string, hint?: string): JSX.Element => (
    <div class="mt-4 first:mt-0">
      <h2 class="text-heading">{text}</h2>
      <Show when={hint}>
        <p class="mt-1 max-w-prose text-ink-2">{hint}</p>
      </Show>
    </div>
  );

  return (
    <>
      <Show when={props.follows}>
        {(older) => <Older older={older()} records={props.records} />}
      </Show>
      <Form
        record={newRecord("permission", props.source.id, props.followsId)}
        save={save}
        codes={codes}
        check={(fields) => ({
          uses: fields.has("uses") ? undefined : w("usesNeeded"),
          edition_ids:
            fields.get("whole_source") === "some" && !fields.has("edition_ids")
              ? w("editionsNeeded")
              : undefined,
          countries:
            fields.get("worldwide") === "some" && !fields.has("countries")
              ? w("countriesNeeded")
              : undefined,
        })}
        onSubmit={(fields) => submit(fields, props.source.id)}
        class="form-long"
      >
        <FormErrors />

        {heading(w("one"), w("oneHint"))}
        <div class="max-w-114">
          <Field name="document" label={w("document")} hint={w("documentHint")} required>
            {(control) => (
              <FileInput
                {...control}
                accept={KINDS}
                maxBytes={LARGEST}
                busy={upload.isPending}
                problem={refused()}
                onPick={pick}
              />
            )}
          </Field>
          <Show when={!refused() && upload.error}>
            {(error) => (
              <div class="mt-2">
                <ErrorNotice
                  message={w("uploadFailed")}
                  // Sending it once more does no harm: nothing names the file yet.
                  error={error() instanceof UnclearSaveError ? error().cause : error()}
                  codes={{ upload_broken: w("documentBroken"), source_purged: c("sourceDeleted") }}
                  busy={upload.isPending}
                  onRetry={() => {
                    const file = chosen();
                    if (file) void send(props.source.id, file);
                  }}
                />
              </div>
            )}
          </Show>
        </div>

        {heading(w("two"))}
        <CheckboxGroup
          name="uses"
          label={w("usesLabel")}
          hint={w("usesHint")}
          options={USES.map((value: Use) => ({
            value,
            label: c(`uses.${value}`),
            hint: c(`usesMean.${value}`),
          }))}
          required
        />

        {heading(w("three"))}
        <Show when={props.editions === undefined}>
          <p class="text-ink-2">{w("editionsNoRight")}</p>
        </Show>
        <RadioGroup
          name="whole_source"
          label={w("scope")}
          defaultValue={isOfEdition ? "some" : undefined}
          options={[
            { value: "all", label: w("scopeAll"), hint: w("scopeAllHint") },
            { value: "some", label: w("scopeSome"), disabled: !props.editions?.length },
          ]}
          onChange={setScope}
          required
        />
        <Show when={props.editions?.length === 0}>
          <p class="text-small text-ink-2">
            {w("noEditionsYet")}{" "}
            <AppLink href={`/editions/new?source=${props.source.id}`} inText>
              {c("newEdition")}
            </AppLink>
          </p>
        </Show>
        <Show when={scope() === "some"}>
          <div class="max-w-114">
            <ChooseSeveral
              name="edition_ids"
              label={w("editions")}
              placeholder={w("chooseEditions")}
              options={(props.editions ?? []).map((one) => ({
                value: one.id,
                label: one.title,
                detail: one.translator_name,
              }))}
              defaultValue={isOfEdition && props.edition ? [props.edition] : undefined}
              required
            />
          </div>
        </Show>

        {heading(w("four"))}
        <RadioGroup
          name="worldwide"
          label={w("place")}
          options={[
            { value: "all", label: w("placeAll"), hint: w("placeAllHint") },
            { value: "some", label: w("placeSome") },
          ]}
          onChange={setPlace}
          required
        />
        <Show when={place() === "some"}>
          <div class="max-w-114">
            <Field name="countries" label={w("countries")} required>
              {(control) => (
                <SelectSeveral
                  {...control}
                  label={w("countries")}
                  placeholder={w("chooseCountries")}
                  options={COUNTRIES}
                />
              )}
            </Field>
          </div>
        </Show>

        {heading(w("five"), c("utc"))}
        <DateRangeInput
          from={{ name: "valid_from", label: w("firstDay"), required: true }}
          to={{ name: "valid_until", label: w("lastDayField"), hint: w("lastDayHint") }}
        />
        <Checkbox
          name="only_while_text_is_latest"
          label={w("latestTick")}
          hint={w("latestTickHint")}
        />

        {heading(w("six"))}
        <Field name="credit" label={w("credit")} hint={w("creditHint")} required>
          {(control) => <TextArea {...control} dir="auto" maxlength={2000} />}
        </Field>
        <Field name="update_duties" label={w("duties")} hint={w("dutiesHint")}>
          {(control) => <TextArea {...control} dir="auto" maxlength={2000} />}
        </Field>

        <FormActions>
          <Button href={props.home}>{w("cancel")}</Button>
          <SubmitButton>{w("check")}</SubmitButton>
        </FormActions>
      </Form>

      <Dialog
        open={isReviewing()}
        onOpenChange={(is) => {
          if (!is) reply(false);
        }}
        title={w("reviewTitle")}
        description={w("reviewText")}
        footer={
          <>
            <Button onClick={() => reply(false)}>{w("reviewBack")}</Button>
            <Button variant="primary" onClick={() => reply(true)}>
              {w("reviewSave")}
            </Button>
          </>
        }
      >
        <Show when={draft()}>
          {(ready) => (
            <Review
              draft={ready()}
              source={props.source}
              editions={props.editions}
              follows={props.follows}
              records={props.records}
            />
          )}
        </Show>
      </Dialog>
    </>
  );
}

/** What the older one says, to compare with the new document, and that it ends for good. */
function Older(props: {
  older: PermissionRecordView;
  records: readonly PermissionRecordView[];
}): JSX.Element {
  return (
    <Note tone="attn" class="mb-6">
      <p class="font-semibold">{w("following")}</p>
      <p>
        {w("followingText", {
          days: daysText(props.older.valid_from, lastDayOf(props.older, props.records), true),
        })}{" "}
        {w("followingLoses")}
      </p>
      <p class="mt-1 text-small text-ink-2">
        {USES.filter((use) => props.older.uses.includes(use))
          .map((use) => c(`uses.${use}`))
          .join("; ")}
        . {scopeText(props.older)}. {whereText(whereOf(props.older, []))}.
      </p>
    </Note>
  );
}

function Review(props: {
  draft: Draft;
  source: SourceView;
  editions: readonly EditionView[] | undefined;
  follows: PermissionRecordView | undefined;
  records: readonly PermissionRecordView[];
}): JSX.Element {
  const today = useUtcDay();
  const body = (): CreatePermissionRecordRequest => props.draft.body;
  const isOver = (): boolean => {
    const { valid_until } = body();
    return valid_until !== null && valid_until < today();
  };
  /** Its own last day, when that comes before this one begins. */
  const olderEnds = (older: PermissionRecordView): string => {
    const own = lastDayOf(older, props.records);
    const day = dayBefore(body().valid_from);
    return formatDate(own !== null && own < day ? own : day, LOCALE);
  };
  /** What the older one allows and this one does not: it is over with the first day of this one. */
  const lost = (): string =>
    USES.filter((use) => props.follows?.uses.includes(use) && !body().uses.includes(use))
      .map((use) => c(`uses.${use}`))
      .join("; ");
  return (
    <>
      <Show when={isOver()}>
        <Note tone="attn" class="mb-4">
          {w("alreadyOver")}
        </Note>
      </Show>
      <Show when={barrierOf(props.source)}>
        <Note tone="info" class="mb-4">
          {w("heldNote")}
        </Note>
      </Show>
      <Show when={props.follows}>
        {(older) => (
          <Note tone="attn" class="mb-4">
            {w("olderEnds", {
              days: daysText(older().valid_from, lastDayOf(older(), props.records), true),
              day: olderEnds(older()),
            })}
            <Show when={lost()}> {w("olderLoses", { uses: lost() })}</Show>
          </Note>
        )}
      </Show>
      <Terms
        terms={{
          ...body(),
          edition_ids: body().edition_ids ?? [],
          countries: body().countries ?? [],
          update_duties: body().update_duties ?? "",
        }}
        names={props.editions && new Map(props.editions.map((one) => [one.id, one.title]))}
        document={
          <>
            <bdi>{body().document_name}</bdi>{" "}
            <span class="figures text-small text-ink-2">
              {formatBytes(props.draft.bytes, LOCALE)}
            </span>
          </>
        }
      />
    </>
  );
}
