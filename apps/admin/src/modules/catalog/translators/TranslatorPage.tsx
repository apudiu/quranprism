import {
  disableTranslator,
  enableTranslator,
  getTranslator,
  listEditions,
  type TranslatorView,
} from "@qp/api-client";
import { useApiQuery } from "@qp/app/api-query";
import { createTranslator } from "@qp/ui";
import { Note } from "@qp/ui/feedback";
import {
  Badge,
  Button,
  DateText,
  Definition,
  DefinitionList,
  type PageAction,
} from "@qp/ui/foundation";
import { FileText, Pencil } from "@qp/ui/icons";
import { Confirm, showToast } from "@qp/ui/overlay";
import { useParams } from "@solidjs/router";
import { Show, createSignal } from "solid-js";

import { Loaded, isGone } from "~/components/Loaded";
import { Page } from "~/components/Page";
import { EditionList } from "~/components/catalog/EditionList";
import { useMay } from "~/lib/account";
import { useApiMutation } from "~/lib/api-mutation";
import { languageName } from "~/lib/catalog/language-name";
import { c } from "~/lib/catalog/text";
import { format } from "~/lib/i18n";

import { TranslatorForm } from "./TranslatorForm";
import { words } from "./messages.en";

const w = createTranslator(words);
const LIST = "/translators";

/** One Translator: who it is, and the Editions of their work. */
export default function TranslatorPage() {
  const params = useParams<{ id: string }>();
  const may = useMay();
  const [open, setOpen] = createSignal<"edit" | "turn">();
  const translator = useApiQuery<TranslatorView>(() => {
    const { id } = params;
    return {
      queryKey: ["translators", id],
      queryFn: ({ signal }) => getTranslator(id, { signal }),
    };
  });
  /** How much goes with them, said before and not after. */
  const published = useApiQuery<number>(() => {
    const { id } = params;
    return {
      queryKey: ["editions", { translator_id: id, state: "published" }, "count"],
      queryFn: async ({ signal }) =>
        (await listEditions({ translator_id: id, state: "published", limit: 1 }, { signal })).total,
    };
  });
  const howMany = (): string => {
    const count = published.data;
    if (published.error) return w("publishedUnknown");
    if (count === undefined) return w("publishedWait");
    return count === 0
      ? w("publishedNone")
      : count === 1
        ? w("publishedOne")
        : w("publishedMany", { count: format.number(count) });
  };
  const turn = useApiMutation<TranslatorView, TranslatorView>({
    mutationFn: ({ id, is_disabled }) =>
      is_disabled ? enableTranslator(id) : disableTranslator(id),
    record: () => translator.data,
    permission: "translator:disable",
    onSuccess: (now) => showToast(now.is_disabled ? w("disableDone") : w("enableDone")),
  });
  const actions = (): PageAction[] => {
    const { data } = translator;
    if (!data || isGone(translator.error)) return [];
    return [
      ...(may("translator:update")
        ? [{ label: w("edit"), icon: Pencil, onSelect: () => void setOpen("edit") }]
        : []),
      ...(may("audit_log:view")
        ? [
            {
              label: c("history"),
              icon: FileText,
              href: `/audit-log?translator=${data.id}`,
              inMenu: true,
            },
          ]
        : []),
      ...(may("translator:disable")
        ? [
            {
              id: "turn",
              label: data.is_disabled ? w("enable") : w("disable"),
              variant: data.is_disabled ? ("secondary" as const) : ("danger" as const),
              onSelect: () => void setOpen("turn"),
              inMenu: true,
            },
          ]
        : []),
    ];
  };
  return (
    <Page
      title={w("translator")}
      heading={isGone(translator.error) ? undefined : translator.data?.name}
      back={{ href: LIST, label: w("back") }}
      actions={actions()}
    >
      <Loaded query={translator} back={<Button href={LIST}>{w("back")}</Button>}>
        {(data) => (
          <>
            <Show when={data().is_disabled}>
              <Note tone="attn" class="mb-6">
                {w("disabledNote")}
              </Note>
            </Show>
            <DefinitionList>
              <Definition label={w("language")}>{languageName(data().language)}</Definition>
              <Definition label={w("state")}>
                <Badge>{data().is_disabled ? w("disabled") : w("active")}</Badge>
              </Definition>
              <Definition label={w("bio")}>
                <Show when={data().bio} fallback={<span class="text-ink-2">{w("none")}</span>}>
                  <span dir="auto" class="block whitespace-pre-line">
                    {data().bio}
                  </span>
                </Show>
              </Definition>
              <Definition label={w("addedOn")}>
                <DateText value={data().created_at} />
              </Definition>
            </DefinitionList>
            <EditionList of="translator" id={data().id} />
            <TranslatorForm
              open={open() === "edit"}
              onOpenChange={(is) => setOpen(is ? "edit" : undefined)}
              translator={data()}
              onSaved={() => showToast(w("saved"))}
            />
            <Confirm
              open={open() === "turn"}
              onOpenChange={(is) => setOpen(is ? "turn" : undefined)}
              title={
                data().is_disabled
                  ? w("enableTitle", { name: data().name })
                  : w("disableTitle", { name: data().name })
              }
              text={
                data().is_disabled ? w("enableText") : w("disableText", { published: howMany() })
              }
              action={data().is_disabled ? w("enable") : w("disable")}
              danger={!data().is_disabled}
              save={turn}
              onConfirm={() => turn.mutate({ ...data() })}
            />
          </>
        )}
      </Loaded>
    </Page>
  );
}
