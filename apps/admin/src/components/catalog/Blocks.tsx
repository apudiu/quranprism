import {
  createCountryBlock,
  deleteCountryBlock,
  type CountryBlockView,
  type CreateCountryBlockRequest,
} from "@qp/api-client";
import {
  Field,
  Form,
  FormActions,
  FormErrors,
  Select,
  SubmitButton,
  TextArea,
  newRecord,
} from "@qp/ui/form";
import { Button, DateText, Section } from "@qp/ui/foundation";
import { Confirm, Dialog, showToast } from "@qp/ui/overlay";
import type { JSX } from "@solidjs/web";
import { For, Show, createMemo, createSignal, untrack } from "solid-js";

import { Loaded } from "~/components/Loaded";
import { useMay } from "~/lib/account";
import { useApiMutation } from "~/lib/api-mutation";
import { COUNTRIES, countryName, countryNames } from "~/lib/catalog/countries";
import { useBlocks } from "~/lib/catalog/queries";
import { c } from "~/lib/catalog/text";

const addCodes = {
  already_blocked: { field: "country", text: c("alreadyBlocked") },
  source_purged: c("sourceDeleted"),
};
const liftCodes = {
  country_block_not_found: c("liftedAlready"),
  source_purged: c("sourceDeleted"),
};

/**
 * Where a Source, or one Edition, is kept out (SRC-8). For an Edition it says as well where its
 * whole Source is: a list without that would call it available where it is not.
 */
export function Blocks(props: {
  kind: "source" | "edition";
  id: string;
  /** The Source of the Edition. */
  source?: string;
  /** Its deletion was asked for: nothing can be added or lifted any more. */
  isFinal: boolean;
}): JSX.Element {
  const may = useMay();
  const blocks = useBlocks();
  const mayChange = (): boolean => may("source:update") && !props.isFinal;
  const [isAdding, setAdding] = createSignal(false);
  const [lifting, setLifting] = createSignal<CountryBlockView>();
  const [isAsking, setAsking] = createSignal(false);

  const own = createMemo(() =>
    (blocks.data ?? [])
      .filter((one) => (props.kind === "source" ? one.source_id : one.edition_id) === props.id)
      .toSorted((a, b) => countryName(a.country).localeCompare(countryName(b.country))),
  );
  const ofSource = createMemo(() =>
    props.kind === "edition"
      ? (blocks.data ?? []).filter((one) => one.source_id === props.source).map((b) => b.country)
      : [],
  );
  const free = (): typeof COUNTRIES =>
    COUNTRIES.filter(({ value }) => !own().some((one) => one.country === value));

  const add = useApiMutation<CreateCountryBlockRequest, CountryBlockView>({
    mutationFn: (block) => createCountryBlock(block),
    permission: "source:update",
    onSuccess: (block) => {
      setAdding(false);
      showToast(c("blockAdded", { country: countryName(block.country) }));
    },
  });
  const lift = useApiMutation<CountryBlockView, void>({
    mutationFn: ({ id }) => deleteCountryBlock(id),
    record: () => blocks.data?.find((one) => one.id === lifting()?.id),
    permission: "source:update",
    onSuccess: (_, { country }) => showToast(c("lifted", { country: countryName(country) })),
  });

  return (
    <Section
      title={c("blocks")}
      action={
        <Show when={mayChange()}>
          <Button size="small" onClick={() => setAdding(true)}>
            {c("block")}
          </Button>
        </Show>
      }
    >
      <Loaded query={blocks}>
        {() => (
          <>
            <p class="max-w-prose text-ink-2">
              {props.kind === "source" ? c("blocksOfSource") : c("blocksOfEdition")}{" "}
              {c("blocksUnknown")}
            </p>
            <Show when={ofSource().length > 0}>
              <p class="mt-2 max-w-prose">
                {c("blocksOfItsSource", { countries: countryNames(ofSource()) })}
              </p>
            </Show>
            <Show
              when={own().length > 0}
              fallback={
                <Show when={ofSource().length === 0}>
                  <p class="mt-3">{c("noBlocks")}</p>
                </Show>
              }
            >
              <ul class="mt-3 border-t border-line">
                <For each={own()} keyed={(one) => one.id}>
                  {(one) => (
                    <li class="flex items-start justify-between gap-4 border-b border-line py-2.5">
                      <div class="min-w-0 [overflow-wrap:anywhere]">
                        <p class="font-semibold">{countryName(one().country)}</p>
                        <p dir="auto" class="whitespace-pre-line">
                          {one().reason}
                        </p>
                        <p class="text-small text-ink-2">
                          <DateText value={one().created_at} />
                          <Show when={one().created_by_name}>
                            {(name) => <> {c("blockedBy", { name: name() })}</>}
                          </Show>
                        </p>
                      </div>
                      <Show when={mayChange()}>
                        <Button
                          size="small"
                          variant="quiet"
                          aria-label={c("liftOf", { country: countryName(one().country) })}
                          onClick={() => {
                            setLifting(untrack(() => ({ ...one() })));
                            setAsking(true);
                          }}
                        >
                          {c("lift")}
                        </Button>
                      </Show>
                    </li>
                  )}
                </For>
              </ul>
            </Show>
          </>
        )}
      </Loaded>

      <Dialog open={isAdding()} onOpenChange={setAdding} title={c("block")}>
        <Form
          record={newRecord("country-block", props.id)}
          save={add}
          codes={addCodes}
          onSubmit={(fields) =>
            add.mutate({
              ...(props.kind === "source" ? { source_id: props.id } : { edition_id: props.id }),
              country: String(fields.get("country")),
              reason: String(fields.get("reason")).trim(),
            })
          }
          class="grid gap-4"
        >
          <FormErrors />
          <Field name="country" label={c("country")} required>
            {(control) => <Select {...control} placeholder={c("chooseCountry")} options={free()} />}
          </Field>
          <Field name="reason" label={c("reason")} hint={c("blockReasonHint")} required>
            {(control) => <TextArea {...control} maxlength={2000} />}
          </Field>
          <FormActions>
            <Button onClick={() => setAdding(false)}>{c("cancel")}</Button>
            <SubmitButton>{c("block")}</SubmitButton>
          </FormActions>
        </Form>
      </Dialog>
      <Confirm
        open={isAsking()}
        onOpenChange={setAsking}
        title={c("liftTitle", { country: countryName(lifting()?.country ?? "") })}
        text={`${c("liftText")} ${c("liftReason", { reason: lifting()?.reason ?? "" })}`}
        action={c("lift")}
        danger
        save={lift}
        codes={liftCodes}
        onConfirm={() => {
          const block = lifting();
          return block ? lift.mutate(block) : false;
        }}
      />
    </Section>
  );
}
