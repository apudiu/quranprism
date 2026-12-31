import { disableUser, enableUser, getUser, type UserView } from "@qp/api-client";
import { useApiQuery } from "@qp/app/api-query";
import { createTranslator } from "@qp/ui";
import { Button, DateText, Definition, DefinitionList, type PageAction } from "@qp/ui/foundation";
import { FileText } from "@qp/ui/icons";
import { Confirm, showToast } from "@qp/ui/overlay";
import { useParams } from "@solidjs/router";
import { createSignal } from "solid-js";

import { Loaded, isGone } from "~/components/Loaded";
import { Page } from "~/components/Page";
import { useMay, useMe } from "~/lib/account";
import { useApiMutation } from "~/lib/api-mutation";

import { Memberships } from "./Memberships";
import { State } from "./State";
import { words } from "./messages.en";

const w = createTranslator(words);
const LIST = "/users";

/** One account: whether it can be used, and the groups it is in (ACL-4, ACL-7, ACC-7). */
export default function UserPage() {
  const params = useParams<{ id: string }>();
  const me = useMe();
  const may = useMay();
  const [isAsking, setAsking] = createSignal(false);
  const user = useApiQuery<UserView>(() => {
    const { id } = params;
    return { queryKey: ["users", id], queryFn: ({ signal }) => getUser(id, { signal }) };
  });
  const bar = useApiMutation<{ id: string; isDisabled: boolean }, void>({
    mutationFn: ({ id, isDisabled }) => (isDisabled ? enableUser(id) : disableUser(id)),
    record: () => user.data,
    permission: "user:disable",
    onSuccess: (_, { isDisabled }) => showToast(isDisabled ? w("enableDone") : w("disableDone")),
  });
  const actions = (): PageAction[] => {
    const { data } = user;
    if (!data || isGone(user.error)) return [];
    return [
      // Nobody locks themselves out by mistake: another member of staff can do it.
      ...(may("user:disable") && data.id !== me.data?.id
        ? [
            {
              id: "bar",
              label: data.is_disabled ? w("enable") : w("disable"),
              variant: "secondary" as const,
              onSelect: () => void setAsking(true),
            },
          ]
        : []),
      ...(may("audit_log:view")
        ? [
            {
              label: w("history"),
              icon: FileText,
              href: `/audit-log?user=${data.id}`,
              inMenu: true,
            },
            { label: w("done"), icon: FileText, href: `/audit-log?by=${data.id}`, inMenu: true },
          ]
        : []),
    ];
  };
  return (
    <Page
      title={w("user")}
      heading={isGone(user.error) ? undefined : user.data?.name}
      back={{ href: LIST, label: w("back") }}
      actions={actions()}
    >
      <Loaded query={user} back={<Button href={LIST}>{w("back")}</Button>}>
        {(data) => (
          <>
            <DefinitionList>
              <Definition label={w("email")}>
                <bdi>{data().email}</bdi>
              </Definition>
              <Definition label={w("state")}>
                <State user={data()} />
              </Definition>
              <Definition label={w("joined")}>
                <DateText value={data().created_at} />
              </Definition>
            </DefinitionList>
            <Memberships user={data()} isMe={data().id === me.data?.id} />
            <Confirm
              open={isAsking()}
              onOpenChange={setAsking}
              title={
                data().is_disabled
                  ? w("enableTitle", { name: data().name })
                  : w("disableTitle", { name: data().name })
              }
              text={data().is_disabled ? w("enableText") : w("disableText")}
              action={data().is_disabled ? w("enable") : w("disable")}
              danger={!data().is_disabled}
              save={bar}
              onConfirm={() => bar.mutate({ id: data().id, isDisabled: data().is_disabled })}
            />
          </>
        )}
      </Loaded>
    </Page>
  );
}
