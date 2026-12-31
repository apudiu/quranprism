import { Button } from "@qp/ui/foundation";
import type { JSX } from "@solidjs/web";
import { QueryClientProvider } from "@tanstack/solid-query";
import { Errored, Loading } from "solid-js";

import { createQueryClient } from "~/lib/query";
import { Router } from "~/router";
import { texts } from "~/texts.en";
import "~/lib/api";
import "./app.css";

export default function App(): JSX.Element {
  const queries = createQueryClient();
  return (
    <QueryClientProvider client={queries}>
      <Router>
        {(props) => (
          <Errored
            fallback={(_, reset) => (
              <main class="mx-auto max-w-2xl p-8" role="alert">
                <p>{texts.broken}</p>
                <Button class="mt-4" onClick={reset}>
                  {texts.again}
                </Button>
              </main>
            )}
          >
            <Loading fallback={<p class="mx-auto max-w-2xl p-8">{texts.loading}</p>}>
              {props.children}
            </Loading>
          </Errored>
        )}
      </Router>
    </QueryClientProvider>
  );
}
