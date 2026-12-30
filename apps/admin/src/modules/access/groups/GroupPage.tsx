import { deleteGroup, getGroup, type GroupView } from "@qp/api-client";
import { createTranslator } from "@qp/ui";
import { Button, DateText, Definition, DefinitionList, Section } from "@qp/ui/foundation";
import type { PageAction } from "@qp/ui/foundation";
import { FileText, Pencil, Trash2 } from "@qp/ui/icons";
import { Confirm, showToast } from "@qp/ui/overlay";
import { useNavigate, useParams } from "@solidjs/router";
import { createSignal } from "solid-js";

import { AppLink } from "~/components/AppLink";
import { Loaded, isGone } from "~/components/Loaded";
import { Page } from "~/components/Page";
import { useMay } from "~/lib/account";
import { useApiMutation } from "~/lib/api-mutation";
import { useApiQuery } from "~/lib/api-query";

import { GroupForm } from "./GroupForm";
import { Permissions } from "./Permissions";
import { words } from "./messages.en";

const w = createTranslator(words);
const LIST = "/groups";

/** One group: what it is, and what it allows (ACL-3, ACL-7). */
export default function GroupPage() {
  const params = useParams<{ id: string }>();
  const navigate = useNavigate();
  const may = useMay();
  const [open, setOpen] = createSignal<"edit" | "delete">();
  const group = useApiQuery<GroupView>(() => {
    const { id } = params;
    return { queryKey: ["groups", id], queryFn: ({ signal }) => getGroup(id, { signal }) };
  });
  const remove = useApiMutation<string, void>({
    mutationFn: (id) => deleteGroup(id),
    record: () => group.data,
    permission: "group:delete",
    onSuccess: () => {
      showToast(w("removed"));
      navigate(LIST, { replace: true });
    },
  });
  const actions = (): PageAction[] => {
    const { data } = group;
    if (!data || isGone(group.error)) return [];
    return [
      ...(may("group:update")
        ? [{ label: w("edit"), icon: Pencil, onSelect: () => void setOpen("edit") }]
        : []),
      ...(may("audit_log:view")
        ? [
            {
              label: w("history"),
              icon: FileText,
              href: `/audit-log?group=${data.id}`,
              inMenu: true,
            },
          ]
        : []),
      ...(may("group:delete")
        ? [
            {
              label: w("remove"),
              icon: Trash2,
              variant: "danger" as const,
              onSelect: () => void setOpen("delete"),
              inMenu: true,
            },
          ]
        : []),
    ];
  };
  return (
    <Page
      title={w("group")}
      heading={isGone(group.error) ? undefined : group.data?.name}
      back={{ href: LIST, label: w("back") }}
      actions={actions()}
    >
      <Loaded query={group} back={<Button href={LIST}>{w("back")}</Button>}>
        {(data) => (
          <>
            <DefinitionList>
              <Definition label={w("description")}>{data().description || w("none")}</Definition>
              <Definition label={w("createdOn")}>
                <DateText value={data().created_at} />
              </Definition>
            </DefinitionList>
            <Section title={w("allows")}>
              <Permissions group={data()} onFailed={() => group.refetch()} />
            </Section>
            <Section title={w("members")}>
              <p class="max-w-prose text-ink-2">
                {w("membersText")}{" "}
                <AppLink href="/users" inText>
                  {w("toUsers")}
                </AppLink>
              </p>
            </Section>
            <GroupForm
              open={open() === "edit"}
              onOpenChange={(is) => setOpen(is ? "edit" : undefined)}
              group={data()}
              onSaved={() => {}}
            />
            <Confirm
              open={open() === "delete"}
              onOpenChange={(is) => setOpen(is ? "delete" : undefined)}
              title={w("removeTitle", { name: data().name })}
              text={w("removeText")}
              action={w("remove")}
              danger
              save={remove}
              onConfirm={() => remove.mutate(data().id)}
            />
          </>
        )}
      </Loaded>
    </Page>
  );
}
