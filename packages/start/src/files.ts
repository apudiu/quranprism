/**
 * Answers with the files of a built app, and with its page for every other address: which pages
 * there are only the app knows. The list of files is read once, so no address leads out of the
 * folder.
 */
export async function answerFrom(
  folder: string,
  policy: string,
): Promise<(request: Request) => Response> {
  const files = new Set<string>();
  for await (const file of new Bun.Glob("**/*").scan(folder)) files.add(`/${file}`);

  const always = {
    "Content-Security-Policy": policy,
    "X-Content-Type-Options": "nosniff",
    // An address in the app names records, and what somebody searched for.
    "Referrer-Policy": "same-origin",
    "Strict-Transport-Security": "max-age=31536000",
  };
  const send = (path: string, cache: string): Response =>
    new Response(Bun.file(folder + path), { headers: { ...always, "Cache-Control": cache } });

  return (request) => {
    if (request.method !== "GET" && request.method !== "HEAD") {
      return new Response(null, { status: 405, headers: { ...always, Allow: "GET, HEAD" } });
    }
    const { pathname } = new URL(request.url);
    // Their names change with what is in them.
    if (pathname.startsWith("/assets/")) {
      if (files.has(pathname)) return send(pathname, "public, max-age=31536000, immutable");
      // A script of an older release is gone, and a page in its place would break the app.
      return new Response(null, {
        status: 404,
        headers: { ...always, "Cache-Control": "no-store" },
      });
    }
    return send(files.has(pathname) ? pathname : "/index.html", "no-cache");
  };
}
