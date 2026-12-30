import { BackToTop, PageHeader, type PageAction } from "@qp/ui/foundation";
import { Title } from "@solidjs/meta";
import { useLocation } from "@solidjs/router";
import type { JSX } from "@solidjs/web";
import { Show, createEffect } from "solid-js";

import { t } from "~/lib/i18n";

/**
 * The place of a page in the frame. At the left, so that it lines up with the bar above it.
 * A word that is longer than its place breaks, instead of making the page wider.
 */
export const PAGE = "w-full px-4 wrap-break-word pb-10 outline-none md:px-7 md:pb-12";

/** narrow for a few fields, normal to read, wide for two columns, table for tables. */
const WIDTHS = {
  narrow: "max-w-lg",
  normal: "max-w-3xl",
  wide: "max-w-300",
  table: "max-w-360",
};

/** The path whose heading was last on screen. Only the browser writes it. */
let shown: string | undefined;

/** The heading that got the focus from here. */
let focused: HTMLElement | undefined;

/** The frame every page uses: the tab's title, the heading, and the landmark around both. */
export function Page(props: {
  /** The kind of page: "Group". The browser's history keeps it, so never a name. */
  title: string;
  /** What stands at the top when that is a name. The title otherwise. */
  heading?: string;
  back?: { href: string; label: string };
  /** A status, a date: what belongs to the heading. */
  meta?: JSX.Element;
  /** The most important one first; on the phone it is in reach of the thumb. */
  actions?: PageAction[];
  width?: keyof typeof WIDTHS;
  children: JSX.Element;
}): JSX.Element {
  const location = useLocation();
  let heading: HTMLHeadingElement | undefined;

  // A page load puts a keyboard and a screen reader at the top. Moving between
  // pages without one leaves them on a link that may be gone, so this does it. From
  // one group to the next the page is the same one, with another address. And a
  // page may give way to another at its own, such as "No access": that takes the
  // focus over.
  createEffect(
    () => location.pathname,
    (path) => {
      const isNext = shown !== undefined && shown !== path;
      const isLost = focused?.isConnected === false && document.activeElement === document.body;
      shown = path;
      if (!isNext && !isLost) return;
      heading?.focus({ preventScroll: true });
      focused = heading;
    },
  );

  return (
    <main
      id="main"
      tabindex="-1"
      class={[
        PAGE,
        // 24 px from the title to what follows, on every page: the line of the title is higher than its text.
        // oxlint-disable-next-line qp/spacing-steps -- 20 and the 4 of that line are 24
        "[&>header+*]:mt-4 md:[&>header+*]:mt-5",
        // Loaded has a box of its own: what is first in it, or in a second one, adds nothing to that.
        "[&>header+[data-loaded]>:first-child]:mt-0 [&>header+[data-loaded]>[data-loaded]:first-child>:first-child]:mt-0",
        // Room for the first action, which stands at the bottom of a phone.
        { "max-md:pb-28": props.actions !== undefined },
        WIDTHS[props.width ?? "normal"],
      ]}
    >
      <Title>{t("shell.pageTitle", { page: props.title })}</Title>
      {/* Lists get long. What is only a form has another width, and Save at its bottom. */}
      <Show when={props.width === "table" || props.width === "wide"}>
        <BackToTop label={t("shell.toTop")} />
      </Show>
      <PageHeader
        heading={props.heading ?? props.title}
        back={props.back}
        meta={props.meta}
        actions={props.actions}
        headingRef={(el) => (heading = el)}
      />
      {props.children}
    </main>
  );
}
