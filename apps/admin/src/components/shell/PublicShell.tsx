import type { JSX } from "@solidjs/web";

import { PageBoundary } from "~/components/shell/PageBoundary";
import { t } from "~/lib/i18n";

/** The frame around a page that stands alone: the brand above it, and one column. */
export function PublicShell(props: {
  /** For the pages of the shared parts, which are no form. */
  wide?: boolean;
  children: JSX.Element;
}): JSX.Element {
  const column = (): string | undefined => (props.wide ? undefined : "mx-auto w-full max-w-lg");
  return (
    <div class="min-h-dvh">
      <header class="border-b border-line bg-surface">
        <p class={[column(), "flex h-14 items-center px-4 font-semibold md:px-7"]}>
          {t("shell.brand")}
        </p>
      </header>
      <div class={[column(), "pt-5"]}>
        <PageBoundary>{props.children}</PageBoundary>
      </div>
    </div>
  );
}
