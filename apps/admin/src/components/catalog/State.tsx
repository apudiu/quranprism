import type { EditionView, SourceView, TextVersionView } from "@qp/api-client";
import { Badge, type Tone } from "@qp/ui/foundation";
import type { JSX } from "@solidjs/web";

import { standingOf, type PermissionStanding, type SourceStanding } from "~/lib/catalog/allowed";
import { c } from "~/lib/catalog/text";

// Only what somebody has to do something about has a colour (DESIGN.md).
const SOURCE: Partial<Record<SourceStanding, Tone>> = { proposed: "attn", purging: "attn" };

export function SourceState(props: {
  source: Pick<SourceView, "state" | "purge_asked_at" | "purged_at">;
}): JSX.Element {
  const standing = (): SourceStanding => standingOf(props.source);
  return <Badge tone={SOURCE[standing()]}>{c(`sourceStates.${standing()}`)}</Badge>;
}

export function PermissionState(props: { standing: PermissionStanding }): JSX.Element {
  return (
    <Badge tone={props.standing === "held" ? "attn" : "plain"}>
      {c(`permissionStates.${props.standing}`)}
    </Badge>
  );
}

export function EditionState(props: { state: EditionView["state"] }): JSX.Element {
  return <Badge>{c(`editionStates.${props.state}`)}</Badge>;
}

// Questions are for somebody. What a program does goes on by itself, and "Refused" is an end.
const TEXT: Partial<Record<TextVersionView["state"], Tone>> = { checking: "attn" };

export function TextState(props: { state: TextVersionView["state"] }): JSX.Element {
  return <Badge tone={TEXT[props.state]}>{c(`texts.states.${props.state}`)}</Badge>;
}
