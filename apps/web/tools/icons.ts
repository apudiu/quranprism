// Draws the icons of the app from public/favicon.svg, in the browser that the tests use. By hand, after
// that one has changed: bun --bun tools/icons.ts
import { join } from "node:path";

import { BROWSERS } from "../e2e/browsers";

const HOME = join(import.meta.dir, "../public");
const svg = await Bun.file(join(HOME, "favicon.svg")).text();
/** Without round corners, for what cuts its own: the mark in the middle, on the ground up to the edge. */
const full = (part: number): string => {
  const side = 64 / part;
  const from = (64 - side) / 2;
  return svg
    .replace('viewBox="0 0 64 64"', `viewBox="${from} ${from} ${side} ${side}"`)
    .replace(
      /<rect [^>]*fill/,
      `<rect x="${from}" y="${from}" width="${side}" height="${side}" fill`,
    );
};

const browser = await BROWSERS[0]!.open();
async function draw(text: string, size: number): Promise<Buffer> {
  const page = await browser.newPage({ viewport: { width: size, height: size } });
  await page.setContent(`<style>*{margin:0}svg{display:block;width:100vw}</style>${text}`);
  const png = await page.screenshot({ omitBackground: true });
  await page.close();
  return png;
}
/** A picture of 32 x 32 in the file that old browsers ask for. */
function ico(png: Buffer): Buffer {
  const head = Buffer.alloc(22);
  head.writeUInt16LE(1, 2);
  head.writeUInt16LE(1, 4);
  head.set([32, 32], 6);
  head.writeUInt16LE(1, 10);
  head.writeUInt16LE(32, 12);
  head.writeUInt32LE(png.length, 14);
  head.writeUInt32LE(22, 18);
  return Buffer.concat([head, png]);
}

await Bun.write(join(HOME, "icons/app-192.png"), await draw(svg, 192));
await Bun.write(join(HOME, "icons/app-512.png"), await draw(svg, 512));
await Bun.write(join(HOME, "icons/apple-180.png"), await draw(full(1), 180));
await Bun.write(join(HOME, "icons/app-maskable-512.png"), await draw(full(0.86), 512));
await Bun.write(join(HOME, "favicon.ico"), ico(await draw(svg, 32)));
await browser.close();
