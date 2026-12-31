import { listUsers, type UserView } from "@qp/api-client";
import { useApiInfiniteQuery } from "@qp/app/api-query";
import { createTranslator } from "@qp/ui";
import { DataTable, FilterBar, type Column } from "@qp/ui/data";
import { EmptyState } from "@qp/ui/feedback";
import { DateText, PersonName } from "@qp/ui/foundation";
import { createSignal } from "solid-js";

import { Lists } from "~/components/Lists";
import { Page } from "~/components/Page";
import { t } from "~/lib/i18n";

import { State } from "./State";
import { words } from "./messages.en";

const w = createTranslator(words);

const columns: Column<UserView>[] = [
  {
    id: "name",
    header: w("name"),
    cell: (row) => <PersonName name={row().name} />,
    phone: "title",
  },
  {
    id: "email",
    header: w("email"),
    cell: (row) => <bdi>{row().email}</bdi>,
    width: "w-80",
    phone: "line",
  },
  {
    id: "state",
    header: w("state"),
    cell: (row) => <State user={row()} />,
    width: "w-52",
    phone: "line",
  },
  {
    id: "joined",
    header: w("joined"),
    cell: (row) => <DateText value={row().created_at} />,
    width: "w-36",
    phone: "hidden",
  },
];

export default function UsersPage() {
  // Not in the address: it would stay in the history of a shared browser.
  const [email, setEmail] = createSignal("");
  const users = useApiInfiniteQuery<UserView>(() => {
    // oxlint-disable-next-line solid/reactivity -- what is asked has to be what the key says
    const asked = email();
    return {
      queryKey: ["users", { email: asked }],
      queryFn: ({ signal, offset }) =>
        listUsers({ limit: 50, offset, email: asked || undefined }, { signal }),
      keepPrevious: true,
    };
  });
  return (
    <Page title={t("access.users.title")} width="table">
      <Lists>
        <FilterBar
          label={w("find")}
          search={{
            label: w("email"),
            value: email(),
            onSearch: (typed) => setEmail(typed.trim()),
          }}
          onClear={() => setEmail("")}
        />
        <DataTable
          label={t("access.users.title")}
          columns={columns}
          rows={users.data}
          query={users}
          rowKey={(user) => user.id}
          rowName={(user) => `${user.name}, ${user.email}`}
          rowHref={(user) => `/users/${user.id}`}
          empty={<EmptyState text={w("empty")} />}
          onClearFilters={email() ? () => setEmail("") : undefined}
        />
      </Lists>
    </Page>
  );
}
