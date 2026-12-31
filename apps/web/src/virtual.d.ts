/** The text of a small script (tools/scripts.ts). */
declare module "virtual:inline/*" {
  const code: string;
  export default code;
}

/** Gives the files and the pages of the built app; made by the build beside dist/server/start.js. */
declare module "virtual:listener" {
  import type { IncomingMessage, ServerResponse } from "node:http";
  export function createListener(): (
    request: IncomingMessage,
    response: ServerResponse,
  ) => Promise<void>;
}
