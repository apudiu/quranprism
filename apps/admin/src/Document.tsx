import { HydrationScript } from "@solidjs/web";
import type { ParentProps } from "solid-js";

/** The HTML around the app. The build adds the script and style tags. */
export default function Document(props: ParentProps) {
  return (
    <html lang="en">
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <meta name="color-scheme" content="light dark" />
        {/* For staff only: no search engine lists it. */}
        <meta name="robots" content="noindex" />
        <link rel="icon" href="/favicon.ico" />
        <HydrationScript />
      </head>
      <body>{props.children}</body>
    </html>
  );
}
