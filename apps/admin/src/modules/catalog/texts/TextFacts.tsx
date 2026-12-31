import type { EditionView, TextVersionView } from "@qp/api-client";
import { createTranslator } from "@qp/ui";
import { DateText, Definition, DefinitionList, formatBytes } from "@qp/ui/foundation";
import type { JSX } from "@solidjs/web";
import { For, Show, createMemo } from "solid-js";

import { c } from "~/lib/catalog/text";
import { isMade, newestOf } from "~/lib/catalog/texts";
import { LOCALE, format } from "~/lib/i18n";

import { words } from "./messages.en";

const w = createTranslator(words);

export function TextFacts(props: {
  version: TextVersionView;
  edition: EditionView | undefined;
  texts: readonly TextVersionView[] | undefined;
}): JSX.Element {
  const says = createMemo(() => {
    const { id, title, language, version, released, url } = props.version.about;
    return [
      id && w("aboutId", { value: id }),
      title && w("aboutTitle", { value: title }),
      language && w("aboutLanguage", { value: language }),
      version && w("aboutVersion", { value: version }),
      released && w("aboutReleased", { value: released }),
      url && w("aboutUrl", { value: url }),
    ].filter((one) => one !== undefined && one !== "");
  });
  const none = (): JSX.Element => <span class="text-ink-2">{w("notSaid")}</span>;
  return (
    <DefinitionList>
      <Definition label={c("texts.versionLabel")}>
        <bdi>{props.version.version || none()}</bdi>
      </Definition>
      <Definition label={c("texts.released")}>
        <Show when={props.version.released_at} fallback={none()}>
          {(day) => <DateText value={day()} zone="UTC" />}
        </Show>
      </Definition>
      <Show when={props.texts && props.version.passed_at && props.version.state !== "refused"}>
        <Definition label={w("newest")}>
          {newestOf(props.texts ?? [])?.id === props.version.id ? w("isNewest") : w("isNotNewest")}
        </Definition>
      </Show>
      <Definition label={c("texts.retrieved")}>
        <DateText value={props.version.retrieved_on} />
      </Definition>
      <Show when={isMade(props.version)}>
        <Definition label={w("passages")}>{format.number(props.version.segment_count)}</Definition>
      </Show>
      <Show when={props.version.has_mapping}>
        <Definition label={w("counting")}>{w("countingOther")}</Definition>
      </Show>
      <Definition label={w("fileSays")}>
        <Show
          when={says().length > 0}
          fallback={<span class="text-ink-2">{w("fileSaysNothing")}</span>}
        >
          <ul>
            <For each={says()}>
              {(one) => (
                <li>
                  <bdi>{one}</bdi>
                </li>
              )}
            </For>
          </ul>
        </Show>
      </Definition>
      <Definition label={w("size")}>{formatBytes(props.version.file_bytes, LOCALE)}</Definition>
      <Definition label={w("fingerprint")}>{props.version.file_sha256}</Definition>
      <Definition label={w("imported")}>
        <DateText value={props.version.created_at} />{" "}
        <Show when={props.version.created_by_name}>
          {(name) => <bdi class="text-ink-2">{w("importedBy", { name: name() })}</bdi>}
        </Show>
      </Definition>
      <Show when={props.version.decided_at}>
        {(day) => (
          <Definition label={w("decided")}>
            <DateText value={day()} />{" "}
            <Show when={props.version.decided_by_name}>
              {(name) => <bdi class="text-ink-2">{w("importedBy", { name: name() })}</bdi>}
            </Show>
          </Definition>
        )}
      </Show>
    </DefinitionList>
  );
}
