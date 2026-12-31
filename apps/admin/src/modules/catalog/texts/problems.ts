// What to do about a file that cannot be used, by the code of the API. Nobody ever repairs a file.
import type { words } from "./messages.en";

export type Todo = Extract<keyof typeof words, `do${string}`>;

const TODO: Record<string, Todo> = {
  other_version: "doVersion",
  no_version: "doVersionMissing",
  same_text: "doSame",
  too_many_findings: "doFindings",
  import_failed: "doOurs",
  read_differently: "doAgain",
  cannot_be_made: "doAnswer",
};

/** Whatever is wrong with the file itself is up to its publisher, also a code that is new here. */
export const todoOf = (code: string): Todo => TODO[code] ?? "doPublisher";

/** One sentence for each thing to do, however many problems lead to it. */
export const todosOf = (problems: readonly { code: string }[]): Todo[] => [
  ...new Set(problems.map((one) => todoOf(one.code))),
];
