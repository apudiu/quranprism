import { NotFound as NotFoundState } from "@qp/ui/feedback";
import { Button } from "@qp/ui/foundation";

import { Page } from "~/components/Page";
import { t } from "~/lib/i18n";
import { HOME } from "~/lib/paths";

export default function NotFound() {
  return (
    <Page title={t("notFound.title")}>
      <NotFoundState
        text={t("states.notFound")}
        action={<Button href={HOME}>{t("notFound.home")}</Button>}
      />
    </Page>
  );
}
