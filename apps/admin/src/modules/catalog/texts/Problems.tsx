import type { FileProblem, TextVersionView } from "@qp/api-client";
import { createTranslator } from "@qp/ui";
import { DataTable, type Column } from "@qp/ui/data";
import { Note } from "@qp/ui/feedback";
import { Section } from "@qp/ui/foundation";
import type { JSX } from "@solidjs/web";
import { For, Show, createMemo } from "solid-js";

import { Lists } from "~/components/Lists";
import { Labelled } from "~/components/catalog/Labelled";
import { format } from "~/lib/i18n";

import { words } from "./messages.en";
import { todosOf } from "./problems";

const w = createTranslator(words);

type Row = FileProblem & { id: string };

const columns: Column<Row>[] = [
  {
    id: "problem",
    header: w("problem"),
    // What it repeats of the file can be in any script.
    cell: (row) => <bdi class="whitespace-pre-wrap">{row().message}</bdi>,
    phone: "title",
  },
  {
    id: "line",
    header: w("line"),
    cell: (row) => (
      <Show when={row().line}>
        {(line) => <Labelled label={w("line")}>{format.number(line())}</Labelled>}
      </Show>
    ),
    align: "end",
    width: "w-28",
    phone: "side",
  },
  {
    id: "ayah",
    header: w("ayah"),
    cell: (row) => <bdi>{row().ayah}</bdi>,
    width: "w-28",
    phone: "line",
  },
];

/** Why a file cannot be used, line by line, for whoever writes to the publisher. */
export function Problems(props: { version: TextVersionView }): JSX.Element {
  const rows = createMemo((): Row[] =>
    props.version.problems.map((one, n) => ({ ...one, id: String(n) })),
  );
  return (
    <Section title={w("problems")}>
      <Note tone="danger">
        <strong class="font-semibold">{w("todo")}</strong>
        <For each={todosOf(props.version.problems)}>{(todo) => <p class="mt-1">{w(todo)}</p>}</For>
      </Note>
      <div class="mt-4">
        <Lists>
          <DataTable
            label={w("problems")}
            columns={columns}
            rows={rows()}
            rowKey={(one) => one.id}
            rowName={(one) => one.message}
          />
        </Lists>
      </div>
      <Show when={props.version.problem_count > props.version.problems.length}>
        <p class="mt-2 text-small text-ink-2">
          {w("problemsMore", {
            shown: format.number(props.version.problems.length),
            all: format.number(props.version.problem_count),
          })}
        </p>
      </Show>
    </Section>
  );
}
