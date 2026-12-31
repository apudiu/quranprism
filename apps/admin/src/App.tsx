import { createQueryClient } from "@qp/app/query";
import { Toaster } from "@qp/ui/overlay";
import { useLocation } from "@solidjs/router";
import type { JSX } from "@solidjs/web";
import { QueryClientProvider } from "@tanstack/solid-query";
import { Errored, Show } from "solid-js";

import { AppShell } from "~/components/shell/AppShell";
import { PageBroken } from "~/components/shell/Broken";
import { PublicShell } from "~/components/shell/PublicShell";
import { AccountProvider } from "~/lib/account-provider";
import { DEMO, isAt, isPublicPath } from "~/lib/paths";
import { SessionProvider } from "~/lib/session";
import { AppUi } from "~/lib/ui";
import { Router } from "~/router";

/** The app of the staff. It runs in the browser alone: its page is one file, the same for all. */
export default function App(): JSX.Element {
  const queryClient = createQueryClient();
  return (
    <Router>
      {(props) => (
        <QueryClientProvider client={queryClient}>
          <SessionProvider>
            <AccountProvider>
              <AppUi>
                {/* A page that breaks stays in the frame (PageBoundary). This is for the frame. */}
                <Errored fallback={(error, reset) => <PageBroken error={error()} reset={reset} />}>
                  <Frame>{props.children}</Frame>
                </Errored>
                <Toaster />
              </AppUi>
            </AccountProvider>
          </SessionProvider>
        </QueryClientProvider>
      )}
    </Router>
  );
}

function Frame(props: { children: JSX.Element }): JSX.Element {
  const location = useLocation();
  return (
    <Show when={isPublicPath(location.pathname)} fallback={<AppShell>{props.children}</AppShell>}>
      <PublicShell wide={isAt(location.pathname, DEMO)}>{props.children}</PublicShell>
    </Show>
  );
}
