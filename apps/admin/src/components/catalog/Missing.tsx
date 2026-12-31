import type { EditionView, TextVersionView } from "@qp/api-client";
import { ApiError } from "@qp/api-client";
import type { JSX } from "@solidjs/web";
import { For } from "solid-js";

import { AppLink } from "~/components/AppLink";
import { useMay } from "~/lib/account";
import type { Lack } from "~/lib/catalog/ground";
import { c } from "~/lib/catalog/text";

const LOCATIONS: Record<string, Lack> = {
  "source.approval": "source",
  "permission.text_display": "permission",
  "translator.enabled": "translator",
  "edition.text": "text",
  "edition.state": "disabled",
  "edition.numbering": "numbering",
  "text.comparison": "comparison",
};

/** What the API found missing when it was asked to publish an Edition or a text. */
export const lacksIn = (error: unknown): Lack[] => {
  if (!(error instanceof ApiError)) return [];
  if (error.code === "not_compared") return ["comparison"];
  return error.code === "permission_missing"
    ? error.fields.flatMap(({ field }) => LOCATIONS[field] ?? [])
    : [];
};

interface Way {
  href: string;
  label: string;
}

/** The text that is nearest to being published. */
const nextText = (texts: readonly TextVersionView[]): TextVersionView | undefined =>
  (["draft", "checking", "building", "importing", "withdrawn"] as const)
    .map((state) => texts.find((one) => one.state === state))
    .find((one) => one !== undefined);

/** What is missing, each with the way to where it is put right. */
export function Lacks(props: {
  lacks: readonly Lack[];
  edition: EditionView;
  /** The texts of the Edition, for the way to the one that comes next. */
  texts?: readonly TextVersionView[];
  /** The text that is to be published, where it is about one. */
  version?: string;
}): JSX.Element {
  const may = useMay();
  const source = (): string => `/sources/${props.edition.source_id}`;
  const edition = (): string => `/editions/${props.edition.id}`;
  const permission = (): Way =>
    may("source:update")
      ? {
          href: `${source()}/permissions/new?edition=${props.edition.id}`,
          label: c("goPermission"),
        }
      : { href: source(), label: c("goPermissions") };
  const text = (): Way => {
    const next = nextText(props.texts ?? []);
    return next
      ? { href: `/texts/${next.id}`, label: c("goText") }
      : { href: `${edition()}/texts/new`, label: c("goImport") };
  };
  const way = (lack: Lack): Way => {
    switch (lack) {
      case "permission":
        return permission();
      case "newest":
        return { href: source(), label: c("goPermissions") };
      case "translator":
        return { href: `/translators/${props.edition.translator_id}`, label: c("goTranslator") };
      case "text":
        return text();
      case "disabled":
      case "numbering":
        return { href: edition(), label: c("goEdition") };
      case "comparison":
        return { href: `/texts/${props.version ?? ""}/surahs`, label: c("goCompare") };
      default:
        return { href: source(), label: c("goSource") };
    }
  };
  return (
    <ul class="mt-1 list-disc ps-5">
      <For each={props.lacks}>
        {(lack) => (
          <li>
            {c(`missing.${lack}`)}{" "}
            <AppLink href={way(lack).href} inText>
              {way(lack).label}
            </AppLink>
          </li>
        )}
      </For>
    </ul>
  );
}
