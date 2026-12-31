import type { EditionView } from "@qp/api-client";
import { createTranslator } from "@qp/ui";
import { Field, RadioGroup } from "@qp/ui/form";
import type { JSX } from "@solidjs/web";

import { typed } from "~/lib/catalog/fields";

import { words } from "./messages.en";

const w = createTranslator(words);

/** What is said about an Edition, and can be changed later as well. */
export function EditionFields(props: { edition?: EditionView }): JSX.Element {
  return (
    <>
      <Field
        name="year"
        label={w("year")}
        hint={w("yearHint")}
        defaultValue={props.edition?.year ?? ""}
        inputmode="numeric"
        maxlength={4}
        short
      />
      <Field
        name="edition"
        label={w("editionName")}
        hint={w("editionNameHint")}
        defaultValue={props.edition?.edition}
        dir="auto"
        maxlength={100}
      />
      <Field
        name="isbn"
        label={w("isbn")}
        defaultValue={props.edition?.isbn}
        spellcheck="false"
        maxlength={20}
      />
      <Field
        name="reviser"
        label={w("reviser")}
        defaultValue={props.edition?.reviser}
        dir="auto"
        maxlength={200}
      />
      <RadioGroup
        name="numbering"
        label={w("numbering")}
        defaultValue={props.edition?.numbering ?? "standard"}
        options={[
          { value: "standard", label: w("numberingStandard") },
          { value: "other", label: w("numberingOther"), hint: w("numberingOtherHint") },
        ]}
        required
      />
    </>
  );
}

/** What the fields hold, as the API takes it: the year is 0 for none. */
export const readEdition = (fields: FormData) => ({
  title: typed(fields, "title"),
  year: Number(typed(fields, "year") || 0),
  edition: typed(fields, "edition"),
  isbn: typed(fields, "isbn").replace(/[\s-]/g, "").toUpperCase(),
  reviser: typed(fields, "reviser"),
  numbering: typed(fields, "numbering") as EditionView["numbering"],
});

export const wrongYear = (fields: FormData): string | undefined =>
  /^([1-9]\d{3})?$/.test(typed(fields, "year")) ? undefined : w("yearWrong");
