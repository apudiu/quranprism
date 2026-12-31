// Starts a built server for a test, and asks it as a browser does.
import { join } from "node:path";

export const HOME = join(import.meta.dir, "..");
export const LANGUAGES = ["en", "fr", "zh-Hans", "fa", "bn"];

const SETTINGS = {
  APP_BASE_URL: "https://web.example",
  API_ORIGIN: "http://internal-api.example:3000",
  COUNTRY_HEADER: "CF-IPCountry",
  MEDIA_ORIGINS: "https://media.example",
};
/** One that nobody uses: a server of another run would answer as if it were ours. */
function freePort(): number {
  const taken = Bun.listen({ hostname: "0.0.0.0", port: 0, socket: { data() {} } });
  taken.stop(true);
  return taken.port;
}

export function spawn(folder: string, env: Record<string, string>) {
  return Bun.spawn(["bun", "--bun", `${folder}/server/start.js`], {
    cwd: HOME,
    env: { PATH: process.env.PATH, NODE_ENV: "production", ...env },
    stdout: "ignore",
    stderr: "pipe",
  });
}

export async function startServer(folder = "dist", env: Record<string, string> = {}) {
  const port = freePort();
  const base = `http://127.0.0.1:${port}`;
  const server = spawn(folder, { ...SETTINGS, PORT: `${port}`, ...env });
  const ask = (path: string, headers: Record<string, string> = {}, init: RequestInit = {}) =>
    fetch(base + path, {
      ...init,
      headers: { "Accept-Encoding": "identity", ...headers },
      redirect: "manual",
    });
  for (let tries = 0; ; tries++) {
    if (await ask("/hc").catch(() => undefined)) break;
    if (tries > 100) throw new Error("the server did not start");
    await Bun.sleep(100);
  }
  return {
    base,
    port,
    server,
    ask,
    textOf: async (path: string, headers?: Record<string, string>) =>
      (await ask(path, headers)).text(),
    stop: () => server.kill("SIGKILL"),
  };
}
export type Running = Awaited<ReturnType<typeof startServer>>;
