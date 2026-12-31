import { Popover } from "@qp/ui/overlay";
import type { JSX } from "@solidjs/web";

import { AccountEntries, SignedInAs } from "~/components/shell/AccountEntries";
import { t } from "~/lib/i18n/t";

/** What AccountMenu opens. */
export function AccountBox(props: {
  open: boolean;
  id: string;
  button: () => HTMLElement | undefined;
  onClose: () => void;
  /** Somebody went to another page, where the focus belongs now. */
  onGo: () => void;
}): JSX.Element {
  return (
    <Popover
      open={props.open}
      onOpenChange={(open) => {
        if (!open) props.onClose();
      }}
      anchor={props.button}
      label={t("shell.account")}
      id={props.id}
    >
      <div
        class="w-64"
        onClick={(e) => {
          const link = e.target.closest("a");
          // A language stays on this page, and so does the focus.
          if (link) (link.hasAttribute("hreflang") ? props.onClose : props.onGo)();
        }}
      >
        <SignedInAs />
        <AccountEntries onSignedOut={() => props.onClose()} />
      </div>
    </Popover>
  );
}
