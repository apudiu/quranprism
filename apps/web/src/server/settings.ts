// What the server is told when it starts. Not in the image: the same one runs in staging and live.
declare const process: { env: Record<string, string | undefined> };

/** The address of a host alone: "https://quranprism.example". */
function origin(name: string, inDevelopment: string): string {
  const given = process.env[name] || (import.meta.env.PROD ? "" : inDevelopment);
  if (!URL.canParse(given)) {
    throw new Error(
      `${name} is ${given ? `"${given}"` : "missing"}. It needs a full address, such as ` +
        '"https://quranprism.example" (docs/RUNNING.md).',
    );
  }
  return new URL(given).origin;
}

export interface Settings {
  /** Where listeners find us: for the addresses that a search engine is given. */
  webOrigin: string;
  /** Where this server finds the API, which need not be where a browser finds it. */
  apiOrigin: string;
  /** The header in which the proxy in front says the country. Empty: nobody knows it (SRC-8). */
  countryHeader: string;
  /** Where sound may come from, besides here: our bucket and the hosts of approved Sources. */
  mediaOrigins: string[];
}

export const readSettings = (): Settings => ({
  webOrigin: origin("APP_BASE_URL", "http://localhost:3002"),
  apiOrigin: origin("API_ORIGIN", process.env.API_PROXY_TARGET ?? "http://localhost:3000"),
  countryHeader: process.env.COUNTRY_HEADER ?? "",
  mediaOrigins: (process.env.MEDIA_ORIGINS ?? "")
    .split(/[\s,]+/)
    .filter(Boolean)
    .map((host) => new URL(host).origin),
});
