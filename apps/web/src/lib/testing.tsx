// A browser tab with a session and a stand-in API, for tests.
import { createQueryClient } from "@qp/app/query";
import { fakeBrowser as fake, showsIn, type FakeAPI } from "@qp/app/testing";
import { render, type JSX } from "@solidjs/web";
import { QueryClientProvider, type QueryClient } from "@tanstack/solid-query";

import { AccountProvider } from "~/lib/account";
import { SessionProvider, useSession } from "~/lib/session";
import { AppUi } from "~/lib/ui";
import { standIn } from "~/server/stand-in";

export { listOf, onScreen, signedInAs, until, type FakeAPI } from "@qp/app/testing";

/** Call in beforeEach. The files beside the API are the double that stands in for the catalog. */
export const fakeBrowser = (): FakeAPI => fake({ file: standIn, mark: "qp.web.signed-in" });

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
