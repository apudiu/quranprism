import { configure } from "@qp/api-client";
import { Button } from "@qp/ui";
import type { JSX } from "@solidjs/web";
import { QueryClientProvider } from "@tanstack/solid-query";
import { Errored, Loading } from "solid-js";

import { createQueryClient } from "~/lib/query";
import { Router } from "~/router";
import "./app.css";

configure({ baseUrl: import.meta.env.VITE_API_BASE_URL ?? "" });

export default function App(): JSX.Element {
  const queries = createQueryClient();
  return (
    <QueryClientProvider client={queries}>
      <Router>
        {(props) => (
          <Errored
            fallback={(_, reset) => (
              <main class="mx-auto max-w-2xl p-8" role="alert">
                <p>This page did not load.</p>
                <Button class="mt-4" onClick={reset}>
                  Try again
                </Button>
              </main>
            )}
          >
            <Loading fallback={<p class="mx-auto max-w-2xl p-8">Loading…</p>}>
              {props.children}
            </Loading>
          </Errored>
        )}
      </Router>
    </QueryClientProvider>
  );
}
