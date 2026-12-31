import { getTextFile, type TextVersionView } from "@qp/api-client";
import { createTranslator } from "@qp/ui";
import type { JSX } from "@solidjs/web";

import { DownloadButton } from "~/components/catalog/DownloadButton";

import { words } from "./messages.en";

const w = createTranslator(words);

/** The file as it was received, to the last byte. The API gives it only to who may import one. */
export function FileButton(props: { version: TextVersionView }): JSX.Element {
  const of = () => {
    const { id } = props.version;
    return {
      queryKey: ["text-file", id],
      queryFn: ({ signal }: { signal: AbortSignal }) => getTextFile(id, { signal }),
    };
  };
  return (
    <DownloadButton
      of={of()}
      permission="edition:import_text"
      label={w("download")}
      failed={w("downloadFailed")}
    />
  );
}
