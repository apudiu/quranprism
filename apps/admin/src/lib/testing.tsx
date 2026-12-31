// A browser tab with a session and a stand-in API, for tests.
import { createQueryClient } from "@qp/app/query";
import { fakeBrowser as fake, showsIn, type FakeAPI } from "@qp/app/testing";
import { render, type JSX } from "@solidjs/web";
import { QueryClientProvider, type QueryClient } from "@tanstack/solid-query";

import { AccountProvider } from "~/lib/account-provider";
import { SessionProvider, useSession } from "~/lib/session";
import { AppUi } from "~/lib/ui";

export { listOf, onScreen, signedInAs, until, type FakeAPI } from "@qp/app/testing";

/** One of the API's ids, that a test can count with. */
export const id = (n: number): string => `00000000-0000-4000-8000-${`${n}`.padStart(12, "0")}`;

/** Call in beforeEach. Somebody may do everything about groups when a test says nothing else. */
export const fakeBrowser = (): FakeAPI =>
  fake({ permissions: ["group:view", "group:create", "group:update"] });

export interface Tab {
  root: HTMLElement;
  cache: QueryClient;
  session: ReturnType<typeof useSession>;
  shows(text: string): Promise<void>;
  close(): void;
}

export function openTab(Content: () => JSX.Element): Tab {
  const cache = createQueryClient();
  let session!: Tab["session"];
  const Inside = () => {
    session = useSession();
    return Content();
  };
  const root = document.body.appendChild(document.createElement("div"));
  const dispose = render(
    () => (
      <QueryClientProvider client={cache}>
        <SessionProvider>
          <AccountProvider>
            <AppUi>
              <Inside />
            </AppUi>
          </AccountProvider>
        </SessionProvider>
      </QueryClientProvider>
    ),
    root,
  );
  return {
    root,
    cache,
    session,
    shows: (text) => showsIn(root, text),
    close() {
      dispose();
      root.remove();
    },
  };
}
