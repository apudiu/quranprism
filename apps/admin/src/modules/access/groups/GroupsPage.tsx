import { listGroups, type GroupView } from "@qp/api-client";
import { useApiInfiniteQuery } from "@qp/app/api-query";
import { createTranslator } from "@qp/ui";
import { DataTable, type Column } from "@qp/ui/data";
import { EmptyState } from "@qp/ui/feedback";
import { Button, DateText } from "@qp/ui/foundation";
import { Plus } from "@qp/ui/icons";
import { showToast } from "@qp/ui/overlay";
import { useNavigate } from "@solidjs/router";
import { Show, createSignal } from "solid-js";

import { Lists } from "~/components/Lists";
import { Page } from "~/components/Page";
import { useMay } from "~/lib/account";
import { t } from "~/lib/i18n";
import { LARGEST_PAGE } from "~/lib/pages";

import { GroupForm } from "./GroupForm";
import { words } from "./messages.en";

const w = createTranslator(words);

const columns: Column<GroupView>[] = [
  { id: "name", header: w("name"), cell: (row) => row().name, phone: "title" },
  {
    id: "description",
    header: w("description"),
    cell: (row) => row().description,
    width: "w-96",
    phone: "line",
  },
  {
    id: "created",
    header: w("createdOn"),
    cell: (row) => <DateText value={row().created_at} />,
    width: "w-36",
    phone: "hidden",
  },
];

export default function GroupsPage() {
  const navigate = useNavigate();
  const may = useMay();
  const [isAdding, setAdding] = createSignal(false);
  const groups = useApiInfiniteQuery<GroupView>(() => ({
    queryKey: ["groups"],
    queryFn: ({ signal, offset }) => listGroups({ limit: LARGEST_PAGE, offset }, { signal }),
  }));
  const add = () => void setAdding(true);
  return (
    <Page
      title={t("access.groups.title")}
      width="table"
      actions={may("group:create") ? [{ label: w("newGroup"), icon: Plus, onSelect: add }] : []}
    >
      <Lists>
        <DataTable
          label={t("access.groups.title")}
          columns={columns}
          rows={groups.data}
          query={groups}
          rowKey={(group) => group.id}
          rowName={(group) => group.name}
          rowHref={(group) => `/groups/${group.id}`}
          empty={
            <EmptyState
              text={w("empty")}
              action={
                <Show when={may("group:create")}>
                  <Button onClick={add}>{w("newGroup")}</Button>
                </Show>
              }
            />
          }
        />
      </Lists>
      <GroupForm
        open={isAdding()}
        onOpenChange={setAdding}
        onSaved={(group) => {
          showToast(w("created"));
          // What it allows is chosen there.
          navigate(`/groups/${group.id}`);
        }}
      />
    </Page>
  );
}
