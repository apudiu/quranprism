import { createQueryClient } from "@qp/app/query";
import { Toaster } from "@qp/ui/overlay";
import type { JSX } from "@solidjs/web";
import { QueryClientProvider } from "@tanstack/solid-query";
import { Errored } from "solid-js";

import { PlayerPlace } from "~/components/player/PlayerPlace";
import { PageBroken } from "~/components/shell/Broken";
import { Frame } from "~/components/shell/Frame";
import { AccountProvider } from "~/lib/account";
import { SessionProvider } from "~/lib/session";
import { AppUi } from "~/lib/ui";
import { Router } from "~/router";
import "./app.css";

/**
 * Everything on the page. The player stands beside the router and beside what catches errors: no
 * page, no language and no page that breaks makes it anew, and the sound goes on.
 */
export default function App(): JSX.Element {
  const queries = createQueryClient();
  return (
    <QueryClientProvider client={queries}>
      <SessionProvider>
        <AccountProvider>
          <AppUi>
            <Router>
              {(props) => (
                // A page that breaks stays in the frame (PageBoundary). This is for the frame.
                <Errored fallback={(error, reset) => <PageBroken error={error()} reset={reset} />}>
                  <Frame>{props.children}</Frame>
                </Errored>
              )}
            </Router>
            <PlayerPlace />
            <Toaster />
          </AppUi>
        </AccountProvider>
      </SessionProvider>
    </QueryClientProvider>
  );
}
