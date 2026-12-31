import { HydrationScript, getRequestEvent, isServer } from "@solidjs/web";
import bangla from "@qp/ui/fonts/anek-bangla.woff2?url";
import latin from "@qp/ui/fonts/anek-latin.woff2?url";
import persian from "@qp/ui/fonts/vazirmatn.woff2?url";
import { For, untrack, type ParentProps } from "solid-js";
import startScript from "virtual:inline/start";

import { direction, locale, type Language } from "~/lib/i18n";
import { t } from "~/lib/i18n/t";

/** The font that most of the page is written in. The others come with their letters, and Chinese with lib/chinese.ts. */
const FONT: Partial<Record<Language, string>> = {
  en: latin,
  fr: latin,
  fa: persian,
  bn: bangla,
};

/** The HTML around the app. The middleware takes the nonces out again, and lets hashes stand for them. */
export default function Document(props: ParentProps) {
  const nonce = isServer ? (getRequestEvent()?.nonce as string | undefined) : undefined;
  // Read here and not in its place: the browser leaves out what is in noscript, and then counts one
  // part of the page fewer than the server did, and finds none of them.
  const noScript = untrack(() => t("shell.noScript"));
  return (
    <html lang={locale()} dir={direction()}>
      <head>
        <meta charset="utf-8" />
        {/* cover: only then does the browser say how much of the bottom a phone needs itself. */}
        <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
        <meta name="color-scheme" content="light dark" />
        {/* In the theme that somebody chose: showTheme of @qp/ui. */}
        <meta
          name="theme-color"
          content="#ffffff"
          media="(prefers-color-scheme: light)"
          data-theme-bar="light"
        />
        <meta
          name="theme-color"
          content="#161d19"
          media="(prefers-color-scheme: dark)"
          data-theme-bar="dark"
        />
        {/* oxlint-disable-next-line solid/no-innerhtml -- our own script, put in by the build */}
        <script nonce={nonce} innerHTML={startScript} />
        <For each={[FONT[locale()]].filter((href) => href !== undefined)}>
          {(href) => (
            <link rel="preload" as="font" type="font/woff2" href={href} crossorigin="anonymous" />
          )}
        </For>
        <link rel="icon" href="/favicon.ico" sizes="32x32" />
        <link rel="icon" href="/favicon.svg" type="image/svg+xml" />
        <link rel="apple-touch-icon" href="/icons/apple-180.png" />
        <link rel="manifest" href={`/${locale()}/app.webmanifest`} />
        <HydrationScript nonce={nonce} />
        <script type="module" src="/src/entry-client.tsx" />
      </head>
      <body>
        <noscript>
          <p class="border-b border-line bg-attn-soft px-4 py-2 text-small">{noScript}</p>
        </noscript>
        {props.children}
      </body>
    </html>
  );
}
