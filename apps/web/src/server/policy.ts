import { createHash } from "node:crypto";

const sum = (text: string): string =>
  `'sha256-${createHash("sha256").update(text).digest("base64")}'`;

export interface Sources {
  /** Where the browser asks the API, when that is not here. */
  api: string | undefined;
  media: readonly string[];
}

/**
 * What a page may load. Its own scripts and styles are named by their sums, which are the same for
 * everybody, unlike a nonce: a page is kept by the CDN and handed to many.
 */
export function policy(
  scripts: readonly string[],
  styles: readonly string[],
  from: Sources,
): string {
  const api = from.api ? [new URL(from.api).origin] : [];
  return [
    "default-src 'self'",
    ["script-src 'self'", ...new Set(scripts.map(sum))].join(" "),
    ["style-src 'self'", ...new Set(styles.map(sum))].join(" "),
    "img-src 'self' data: blob:",
    ["media-src 'self' blob:", ...from.media].join(" "),
    ["connect-src 'self'", ...api, ...from.media].join(" "),
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join("; ");
}

/**
 * Takes the nonce out of a page, and gives what it stood on. Only our own code knew it, so a script
 * that came in with a text has none and does not run.
 */
export function withoutNonce(
  html: string,
  nonce: string,
): { html: string; scripts: string[]; styles: string[] } {
  const mark = ` nonce="${nonce}"`;
  const inside = (tag: string): string[] =>
    [...html.matchAll(new RegExp(`<${tag}([^>]*)>([\\s\\S]*?)</${tag}>`, "g"))]
      .filter(([, attributes, text]) => attributes!.includes(mark) && text)
      .map(([, , text]) => text!);
  const scripts = inside("script");
  const styles = inside("style");
  return { html: html.replaceAll(mark, ""), scripts, styles };
}
