import { Button } from "@qp/ui/foundation";
import type { RouteDefinition } from "@solidjs/router";
import { httpStatus } from "@solidjs/web";

import { Page } from "~/components/Page";
import { t } from "~/lib/i18n/t";
import { pathTo } from "~/lib/pages";

// In preload, so the status is set before the first byte leaves the server.
export const route = { preload: () => httpStatus(404) } satisfies RouteDefinition;

export default function NotFound() {
  return (
    <Page title={t("notFound.title")}>
      <p class="max-w-prose">{t("notFound.text")}</p>
      <Button class="mt-6" href={pathTo("/")}>
        {t("notFound.home")}
      </Button>
    </Page>
  );
}
