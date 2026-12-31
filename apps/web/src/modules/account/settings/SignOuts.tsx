import { Button, Section } from "@qp/ui/foundation";
import { Confirm } from "@qp/ui/overlay";
import { useNavigate } from "@solidjs/router";
import type { JSX } from "@solidjs/web";
import { Show, createSignal, untrack } from "solid-js";

import { ErrorNotice } from "~/components/ErrorNotice";
import { pathTo } from "~/lib/pages";
import { useSession } from "~/lib/session";

import { t } from "./words";

/** Signing out here, and on every device, such as after losing one. What plays goes on. */
export function SignOuts(): JSX.Element {
  const session = useSession();
  const navigate = useNavigate();
  const [isAsking, setAsking] = createSignal(false);
  const [running, setRunning] = createSignal<"here" | "everywhere">();
  const [error, setError] = createSignal<unknown>();
  // Not a signal, which a second press in the same moment would still find as it was.
  let isRunning = false;
  const run = async (where: "here" | "everywhere"): Promise<boolean> => {
    if (isRunning) return false;
    isRunning = true;
    setRunning(where);
    setError(undefined);
    try {
      await (where === "here" ? session.signOut() : session.signOutEverywhere());
      setAsking(false);
      navigate(untrack(() => pathTo("/")));
      return true;
    } catch (why) {
      setError(why);
      return false;
    } finally {
      isRunning = false;
      setRunning(undefined);
    }
  };
  return (
    <Section title={t("signOut.title")}>
      <div class="flex flex-wrap gap-3">
        <Button busy={running() === "here"} onClick={() => void run("here")}>
          {t("signOut.here")}
        </Button>
        <Button
          variant="quiet"
          onClick={() => {
            setError(undefined);
            setAsking(true);
          }}
        >
          {t("signOut.everywhere")}
        </Button>
      </div>
      <Show when={error() && !isAsking()}>
        <div class="mt-3">
          <ErrorNotice message={t("signOut.failed")} error={error()} />
        </div>
      </Show>
      <Confirm
        open={isAsking()}
        onOpenChange={setAsking}
        title={t("signOut.askTitle")}
        text={t("signOut.askText")}
        action={t("signOut.everywhere")}
        save={{
          get isPending() {
            return running() === "everywhere";
          },
          isBlocked: false,
          get error() {
            return error();
          },
          reset: () => void setError(undefined),
        }}
        onConfirm={() => run("everywhere")}
      />
    </Section>
  );
}
