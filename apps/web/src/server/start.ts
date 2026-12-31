// Runs the built app: dist/server/start.js, which the image starts. The build plugin's own starter
// gives the files and the pages; this puts around it what it lacks.
import { createServer } from "node:http";

import { createListener } from "virtual:listener";

declare const process: {
  env: Record<string, string | undefined>;
  exit: (code: number) => never;
  once: (signal: "SIGTERM" | "SIGINT", then: () => void) => void;
};

/** Longer than a page may take. Whoever has not had all of a file by then asks for it again. */
const LONGEST_END_MS = 10_000;

const answer = createListener();
let running = 0;
let isEnding = false;

const server = createServer((request, response) => {
  running++;
  response.once("close", () => {
    running--;
    if (isEnding && running === 0) process.exit(0);
  });
  // The files of the app too: what is no script is never taken for one.
  response.setHeader("X-Content-Type-Options", "nosniff");
  response.setHeader("Strict-Transport-Security", "max-age=31536000");
  if (isEnding) response.setHeader("Connection", "close");
  void answer(request, response);
});

/** Takes nobody new, and ends as soon as the last answer is sent. */
function end(): void {
  if (isEnding) return;
  isEnding = true;
  server.close();
  if (running === 0) process.exit(0);
  setTimeout(() => process.exit(0), LONGEST_END_MS);
}
process.once("SIGTERM", end);
process.once("SIGINT", end);

const port = Number(process.env.PORT ?? 3000);
server.listen(port, process.env.HOST, () => console.log(`Listening on port ${port}`));
