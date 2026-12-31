// The server of a built app. The build makes dist/server/start.js of it, and Bun runs that.
import { join } from "node:path";

import { answerFrom } from "./files.ts";

/** Put in by the build (vite.ts). */
declare const PAGE_POLICY: string;

const answer = await answerFrom(join(import.meta.dir, "../client"), PAGE_POLICY);
const server = Bun.serve({ port: Number(process.env.PORT ?? 3000), fetch: answer });
console.log(`Listening on ${server.url.href}`);
