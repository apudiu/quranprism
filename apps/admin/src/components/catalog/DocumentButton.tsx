import { getPermissionDocument, type DocumentAddress } from "@qp/api-client";
import { useApiQuery } from "@qp/app/api-query";
import { Button } from "@qp/ui/foundation";
import { Download } from "@qp/ui/icons";
import type { JSX } from "@solidjs/web";
import { Show, createEffect, createSignal } from "solid-js";

import { ErrorNotice } from "~/components/ErrorNotice";
import { useMay } from "~/lib/account";
import { c } from "~/lib/catalog/text";

/**
 * Fetches the letter of a permission. Its address holds for five minutes, so a new one is asked for
 * at each press and none is kept on the page. The API gives it only to who may change a Source.
 */
export function DocumentButton(props: { record: string }): JSX.Element {
  const may = useMay();
  const [press, setPress] = createSignal(0);
  const address = useApiQuery<DocumentAddress>(() => {
    const { record } = props;
    return {
      queryKey: ["permission-document", record, press()],
      queryFn: ({ signal }) => getPermissionDocument(record, { signal }),
      enabled: press() > 0,
    };
  });
  /** The answer is read again after a save, and at a return to the tab. Nobody pressed for that. */
  let served = 0;
  createEffect(
    () => ({ url: address.data?.url, turn: press() }),
    ({ url, turn }) => {
      if (!url || turn === served) return;
      served = turn;
      // It comes as a download, so this page stays. A new window would be blocked, as the press is over.
      const link = document.createElement("a");
      link.href = url;
      link.rel = "noreferrer";
      link.click();
    },
  );
  return (
    <>
      <Show when={may("source:update")}>
        <Button
          size="small"
          icon={Download}
          busy={press() > 0 && address.isPending}
          onClick={() => void setPress((n) => n + 1)}
        >
          {c("download")}
        </Button>
      </Show>
      <Show when={address.error}>
        {(error) => (
          <div class="mt-2">
            <ErrorNotice message={c("downloadFailed")} error={error()} />
          </div>
        )}
      </Show>
    </>
  );
}
