import { getPermissionDocument } from "@qp/api-client";
import type { JSX } from "@solidjs/web";

import { c } from "~/lib/catalog/text";

import { DownloadButton } from "./DownloadButton";

/** The letter of a permission. The API gives it only to who may change a Source. */
export function DocumentButton(props: { record: string }): JSX.Element {
  const of = () => {
    const { record } = props;
    return {
      queryKey: ["permission-document", record],
      queryFn: ({ signal }: { signal: AbortSignal }) => getPermissionDocument(record, { signal }),
    };
  };
  return (
    <DownloadButton
      of={of()}
      permission="source:update"
      label={c("download")}
      failed={c("downloadFailed")}
    />
  );
}
