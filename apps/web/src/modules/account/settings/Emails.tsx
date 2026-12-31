import {
  listNotificationPreferences,
  setNotificationPreference,
  type NotificationPreference,
  type NotificationPreferenceType,
} from "@qp/api-client";
import { useApiMutation } from "@qp/app/api-mutation";
import { useApiQuery } from "@qp/app/api-query";
import { SkeletonLines } from "@qp/ui/feedback";
import { Switch } from "@qp/ui/form";
import { Section } from "@qp/ui/foundation";
import type { JSX } from "@solidjs/web";
import { For, Show } from "solid-js";

import { ErrorNotice } from "~/components/ErrorNotice";

import { t } from "./words";

const EMAILS = ["me", "emails"];

/** A kind that this app has no words for yet is left out, and stays as it is. */
const NAMES: Partial<Record<NotificationPreferenceType, Parameters<typeof t>[0]>> = {
  playlist_shared_to_you: "emails.shared",
  playlist_reciter_unavailable: "emails.reciter",
  public_link_disabled: "emails.link",
};

/** Which notifications come as an email too (NOT-12). */
export function Emails(): JSX.Element {
  const kinds = useApiQuery(() => ({
    queryKey: EMAILS,
    queryFn: ({ signal }) => listNotificationPreferences({ signal }),
  }));
  const known = (): NotificationPreference[] | undefined =>
    kinds.data?.items.filter(({ type }) => NAMES[type]);
  return (
    <Section title={t("emails.title")}>
      <p class="text-small text-ink-2">{t("emails.text")}</p>
      <Show when={kinds.error && !kinds.data}>
        <ErrorNotice
          message={t("emails.failed")}
          error={kinds.error}
          onRetry={() => kinds.refetch()}
        />
      </Show>
      <Show when={kinds.isPending}>
        <SkeletonLines count={3} class="h-11" />
      </Show>
      <For each={known() ?? []} keyed={(one) => one.type}>
        {(one) => <Kind kind={one()} />}
      </For>
    </Section>
  );
}

/** One kind, saved as it is pressed. */
function Kind(props: { kind: NotificationPreference }): JSX.Element {
  const save = useApiMutation<{ type: NotificationPreferenceType; email: boolean }, unknown>({
    isRepeatable: true,
    mutationFn: ({ type, email }) => setNotificationPreference(type, { email }),
    invalidates: () => [EMAILS],
  });
  return (
    <Switch
      label={t(NAMES[props.kind.type]!)}
      checked={props.kind.email}
      busy={save.isPending}
      onChange={(email) => void save.mutate({ type: props.kind.type, email })}
      problem={
        <Show when={save.error}>
          {(error) => <ErrorNotice message={t("emails.notSaved")} error={error()} />}
        </Show>
      }
    />
  );
}
