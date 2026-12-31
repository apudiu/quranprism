import {
  approveSource,
  listEditions,
  refuseSource,
  withdrawSource,
  type ApproveSourceRequest,
  type PermissionRecordView,
  type SourceCriteria,
  type SourceView,
} from "@qp/api-client";
import { useApiQuery, type ApiQuery } from "@qp/app/api-query";
import { createTranslator } from "@qp/ui";
import { Checkbox, Field, TextArea, type FormCodes } from "@qp/ui/form";
import { ReasonDialog } from "@qp/ui/form/inputs";
import { Confirm, showToast } from "@qp/ui/overlay";
import type { JSX } from "@solidjs/web";
import { For } from "solid-js";

import { useMay } from "~/lib/account";
import { useApiMutation } from "~/lib/api-mutation";
import { typed } from "~/lib/catalog/fields";
import { c } from "~/lib/catalog/text";
import { format } from "~/lib/i18n";

import { words } from "./messages.en";

const w = createTranslator(words);

export type Decision = "approve" | "refuse" | "withdraw";

const CRITERIA = [
  "recognised_publisher",
  "named_translator",
  "identifiable_edition",
  "traceable_origin",
  "no_copy",
] as const satisfies (keyof SourceCriteria)[];

const codes: FormCodes = {
  wrong_state: w("wrongState"),
  source_purged: c("sourceDeleted"),
  criteria_not_met: w("unmet"),
};

/** The three decisions about a Source, each with its reason (SRC-2, SRC-10). */
export function Decide(props: {
  source: SourceView;
  records: ApiQuery<PermissionRecordView[]>;
  open: Decision | undefined;
  onClose: () => void;
}): JSX.Element {
  const may = useMay();
  const approve = useApiMutation<{ id: string; request: ApproveSourceRequest }, SourceView>({
    mutationFn: ({ id, request }) => approveSource(id, request),
    record: () => props.source,
    permission: "source:update",
    onSuccess: () => showToast(w("approveDone")),
  });
  const refuse = useApiMutation<{ id: string; reason: string }, SourceView>({
    mutationFn: ({ id, reason }) => refuseSource(id, { reason }),
    permission: "source:update",
    onSuccess: () => showToast(w("refuseDone")),
  });
  const withdraw = useApiMutation<{ id: string; reason: string }, SourceView>({
    mutationFn: ({ id, reason }) => withdrawSource(id, { reason }),
    permission: "source:update",
    onSuccess: () => showToast(w("withdrawDone")),
  });

  const published = useApiQuery<number>(() => {
    const { id } = props.source;
    return {
      queryKey: ["editions", { source_id: id, state: "published" }, "count"],
      queryFn: async ({ signal }) =>
        (await listEditions({ source_id: id, state: "published", limit: 1 }, { signal })).total,
      enabled: may("translator:view") && props.open === "withdraw",
    };
  });
  /** How much it takes away, said before and not after. */
  const numbers = (): string => {
    const records = props.records.data;
    const count = published.data;
    if (props.records.error ?? published.error) return w("numbersFailed");
    if (records === undefined || (count === undefined && may("translator:view"))) {
      return w("numbersWait");
    }
    const inForce = records.filter((one) => one.status === "in_force").length;
    return w("numbersOf", {
      editions:
        count === undefined
          ? w("publishedHidden")
          : count === 0
            ? w("publishedNone")
            : count === 1
              ? w("publishedOne")
              : w("publishedMany", { count: format.number(count) }),
      permissions:
        inForce === 0
          ? w("forceNone")
          : inForce === 1
            ? w("forceOne")
            : w("forceMany", { count: format.number(inForce) }),
    });
  };
  const close = (is: boolean): void => {
    if (!is) props.onClose();
  };
  const hasDescription = (): boolean => props.source.description.trim() !== "";

  return (
    <>
      <Confirm
        open={props.open === "approve"}
        onOpenChange={close}
        title={w("approveTitle", { name: props.source.name })}
        text={hasDescription() ? w("approveText") : w("approveNeedsDescription")}
        action={hasDescription() ? w("approve") : undefined}
        fields={() => (
          <div class="grid gap-3">
            <div>
              <For each={CRITERIA}>
                {(name) => (
                  <Checkbox name={`criteria.${name}`} label={c(`criteria.${name}`)} required />
                )}
              </For>
            </div>
            <Field name="reason" label={w("whyApprove")} hint={w("whyApproveHint")} required>
              {(control) => <TextArea {...control} maxlength={2000} />}
            </Field>
          </div>
        )}
        save={approve}
        codes={codes}
        onConfirm={(fields) =>
          approve.mutate({
            id: props.source.id,
            request: {
              // What was ticked, and nothing that was only asked.
              criteria: Object.fromEntries(
                CRITERIA.map((name) => [name, fields.has(`criteria.${name}`)]),
              ) as unknown as SourceCriteria,
              reason: typed(fields, "reason"),
            },
          })
        }
      />
      <ReasonDialog
        open={props.open === "refuse"}
        onOpenChange={close}
        record={props.source}
        title={w("refuseTitle", { name: props.source.name })}
        text={w("refuseText")}
        action={w("refuse")}
        danger
        hint={w("whyHint")}
        save={refuse}
        codes={codes}
        onReason={(reason, { id }) => refuse.mutate({ id, reason })}
      />
      <ReasonDialog
        open={props.open === "withdraw"}
        onOpenChange={close}
        record={props.source}
        title={w("withdrawTitle", { name: props.source.name })}
        text={w("withdrawText", { numbers: numbers() })}
        action={w("withdraw")}
        danger
        hint={w("whyHint")}
        save={withdraw}
        codes={codes}
        onReason={(reason, { id }) => withdraw.mutate({ id, reason })}
      />
    </>
  );
}
