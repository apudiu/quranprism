/** An address with a host that a browser can go to, without the last slash. vite.config.ts asks for one, too. */
export function webAddress(given: string | undefined): string | undefined {
  if (!given || !URL.canParse(given)) return undefined;
  const { protocol } = new URL(given);
  return protocol === "https:" || protocol === "http:" ? given.replace(/\/+$/, "") : undefined;
}
