import { takesFocus } from "@qp/app/focus";
import { BackToTop, PageHeader, type PageAction } from "@qp/ui/foundation";
import { Head, Link, Meta, Title } from "@solidjs/meta";
import { useLocation } from "@solidjs/router";
import { getRequestEvent, isServer, type JSX } from "@solidjs/web";
import { For, Show, createEffect } from "solid-js";

import { LANGUAGES } from "~/lib/i18n/languages";
import { t } from "~/lib/i18n/t";
import { inLanguage, languageOf, withoutLanguage } from "~/lib/paths";

/** The place of a page in the frame. A word that is longer than its place breaks, and the page stays as wide. */
export const PAGE = "w-full px-4 wrap-break-word pb-10 outline-none md:px-7 md:pb-12";

/** narrow for a few fields, normal to read, wide for a list in two columns. */
const WIDTHS = {
  narrow: "max-w-lg",
  normal: "max-w-3xl",
  wide: "max-w-300",
};

/** The page whose heading was last on screen, whatever its language. Only the browser writes it. */
let shown: string | undefined;

/** The heading that got the focus from here. */
let focused: HTMLElement | undefined;

/** Where the web app is, for an address that is read somewhere else. The server is told. */
const origin = (): string =>
  isServer ? ((getRequestEvent()?.locals.webOrigin as string | undefined) ?? "") : location.origin;

/** The page in every language, for a search engine and for "Share" of a phone (LOC-5). */
function Addresses(): JSX.Element {
  const here = useLocation();
  const path = (): string => withoutLanguage(here.pathname);
  return (
    <Head>
      <Link rel="canonical" href={origin() + here.pathname} />
      <For each={LANGUAGES}>
        {(language) => (
          <Link
            key={`alternate-${language}`}
            rel="alternate"
            hreflang={language}
            href={origin() + inLanguage(language, path())}
          />
        )}
      </For>
      <Link key="alternate" rel="alternate" hreflang="x-default" href={origin() + path()} />
    </Head>
  );
}

/** The frame every page uses: the tab's title, the heading, and the landmark around both. */
export function Page(props: {
  /** What it is, for the tab, the history and a search engine. Never the name of a playlist. */
  title: string;
  /** What stands at the top when that is something else. */
  heading?: string;
  /** One sentence for a search engine. A page without one is not meant for it. */
  description?: string;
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

  // A page load puts a keyboard and a screen reader at the top. Moving between pages without one
  // leaves them on a link that may be gone, so this does it. The same page in another language is
  // no other one. And a page may give way to another at its own address, such as "Something went
  // wrong": that takes the focus over.
  createEffect(
    () => withoutLanguage(location.pathname),
    (path) => {
      const isNext = shown !== undefined && shown !== path;
      const isLost =
        takesFocus() ||
        (focused?.isConnected === false && document.activeElement === document.body);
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
        // Room for the first action, which stands at the bottom of a phone.
        { "max-md:pb-28": props.actions !== undefined },
        WIDTHS[props.width ?? "normal"],
      ]}
    >
      <Title>{t("shell.pageTitle", { page: props.title })}</Title>
      <Show
        when={props.description && languageOf(location.pathname) ? props.description : undefined}
        fallback={<Meta name="robots" content="noindex" />}
      >
        {(description) => (
          <>
            <Meta name="description" content={description()} />
            <Addresses />
          </>
        )}
      </Show>
      <Show when={props.width === "wide"}>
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
