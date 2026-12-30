import { listGroups, type GroupView } from "@qp/api-client";
import { createTranslator } from "@qp/ui";
import { DataTable, type Column } from "@qp/ui/data";
import { EmptyState } from "@qp/ui/feedback";

import { Lists } from "~/components/Lists";
import { Page } from "~/components/Page";
import { useApiInfiniteQuery } from "~/lib/api-query";
import { t } from "~/lib/i18n";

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
];

export default function GroupsPage() {
  const groups = useApiInfiniteQuery<GroupView>(() => ({
    queryKey: ["groups"],
    queryFn: ({ signal, offset }) => listGroups({ limit: 50, offset }, { signal }),
  }));
  return (
    <Page title={t("access.groups.title")} width="table">
      <Lists>
        <DataTable
          label={t("access.groups.title")}
          columns={columns}
          rows={groups.data}
          query={groups}
          rowKey={(group) => group.id}
          rowName={(group) => group.name}
          empty={<EmptyState text={w("empty")} />}
        />
      </Lists>
    </Page>
  );
}
