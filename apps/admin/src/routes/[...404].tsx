import { Button } from "@qp/ui";
import { Title } from "@solidjs/meta";
import type { RouteDefinition } from "@solidjs/router";
import { httpStatus } from "@solidjs/web";

import { paths } from "~/router";

// In preload, so the status is set before the first byte leaves the server.
export const route = { preload: () => httpStatus(404) } satisfies RouteDefinition;

export default function NotFound() {
  return (
    <main class="mx-auto max-w-2xl p-8">
      <Title>Page not found · quranprism</Title>
      <h1 class="text-2xl font-semibold">Page not found</h1>
      <Button class="mt-6" href={paths()}>
        To the start page
      </Button>
    </main>
  );
}
