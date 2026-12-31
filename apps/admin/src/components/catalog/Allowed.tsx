import type { CountryBlockView, PermissionRecordView, SourceView } from "@qp/api-client";
import { Note } from "@qp/ui/feedback";
import { Badge, Definition, DefinitionList } from "@qp/ui/foundation";
import type { JSX } from "@solidjs/web";
import { For, Show, createMemo } from "solid-js";

import { AppLink } from "~/components/AppLink";
import {
  USES,
  allowedNow,
  barrierOf,
  blockedIn,
  type Grant,
  type Use,
} from "~/lib/catalog/allowed";
import { ENDS_SOON } from "~/lib/catalog/queries";
import { c, endsText, scopeText, untilText, whereText } from "~/lib/catalog/text";

/**
 * The answer that staff come for: what may be used today, for what, where, and until when. It takes
 * the state of the Source and the blocked countries into account, not only the permissions: a
 * permission that is in force allows nothing of a Source that nobody approved.
 */
export function Allowed(props: {
  source: SourceView;
  records: readonly PermissionRecordView[];
  blocks: readonly CountryBlockView[];
  /** Only what counts for this Edition. */
  edition?: string;
}): JSX.Element {
  const barrier = createMemo(() => barrierOf(props.source));
  const allowed = createMemo(() =>
    allowedNow(props.source, props.records, {
      edition: props.edition,
      blocked: blockedIn(props.blocks, { source: props.source.id, edition: props.edition }),
    }),
  );
  return (
    <Show
      when={!barrier()}
      fallback={
        <Note tone="attn">
          <Show when={barrier()}>{(why) => <>{c(`nothing.${why()}`)}</>}</Show>
        </Note>
      }
    >
      <Show
        when={allowed().size > 0}
        fallback={
          <Note tone="attn">
            {props.edition === undefined ? c("noneInForce") : c("noneInForceEdition")}
          </Note>
        }
      >
        <DefinitionList>
          <For each={USES}>
            {(use) => (
              <Definition label={c(`uses.${use}`)}>
                <Show
                  when={allowed().get(use)}
                  fallback={<span class="text-ink-2">{c("notAllowed")}</span>}
                >
                  {(grants) => (
                    <ul class="grid gap-2">
                      <For each={grants()} keyed={(grant) => grant.record.id}>
                        {(grant) => (
                          <li>
                            <OneGrant use={use} grant={grant()} edition={props.edition} />
                          </li>
                        )}
                      </For>
                    </ul>
                  )}
                </Show>
              </Definition>
            )}
          </For>
        </DefinitionList>
        <p class="mt-2 text-small text-ink-3">{c("utc")}</p>
      </Show>
    </Show>
  );
}

function OneGrant(props: { use: Use; grant: Grant; edition: string | undefined }): JSX.Element {
  const record = (): PermissionRecordView => props.grant.record;
  /** Only when this use ends with it, and nothing else goes on to allow it. */
  const left = (): number | undefined => {
    const { days_left, ending } = record();
    const isEnding = ending.some(
      (one) =>
        one.use === props.use &&
        (props.edition === undefined ||
          one.edition_id === null ||
          one.edition_id === props.edition),
    );
    return isEnding && days_left !== null && days_left <= ENDS_SOON ? days_left : undefined;
  };
  return (
    <>
      <span class="block font-semibold">{whereText(props.grant.where)}</span>
      <span class="block text-small text-ink-2">
        {[
          ...(props.edition === undefined ? [scopeText(record())] : []),
          untilText(props.grant.until),
        ].join(", ")}
        <Show when={left() !== undefined}>
          {" "}
          <Badge tone="attn">{endsText(left() ?? 0)}</Badge>
        </Show>
      </span>
      <Show when={record().only_while_text_is_latest}>
        <span class="block text-small text-ink-2">{c("onlyLatest")}</span>
      </Show>
      <AppLink
        href={`/sources/${record().source_id}/permissions/${record().id}`}
        class="text-small"
      >
        {c("seePermission")}
      </AppLink>
    </>
  );
}
