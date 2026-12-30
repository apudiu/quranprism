// After StatusMark of Solid Bits (https://solid-bits.dev), with our colours and times, and with CSS
// in place of the animation library. MIT with Commons Clause: free in a product, but the part itself
// may not be sold or passed on (ADR 0025).
//
// Copyright (c) 2026 David Haz
//
// Permission is hereby granted, free of charge, to any person obtaining a copy of this software and
// associated documentation files (the "Software"), to deal in the Software without restriction,
// including without limitation the rights to use, copy, modify, merge, publish, distribute,
// sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is
// furnished to do so, subject to the following conditions: the above copyright notice and this
// permission notice shall be included in all copies or substantial portions of the Software.
//
// THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT
// NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND
// NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM,
// DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT
// OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
import type { JSX } from "@solidjs/web";

export type StepStatus = "pending" | "running" | "done" | "failed" | "cancelled";

const INK: Record<StepStatus, string> = {
  pending: "text-ink-3",
  running: "text-brand",
  done: "text-brand",
  failed: "text-danger",
  cancelled: "text-ink-3",
};

/** Parts of the way around: eight short dashes, most of a ring, what is done, or all of it. */
function dashes(status: StepStatus, progress: number | undefined): string {
  if (status === "pending" || status === "cancelled") return "0.0375 0.0875";
  if (status !== "running") return "1 0";
  const share = progress === undefined ? 0.68 : Math.min(1, Math.max(0, progress));
  return `${String(share)} ${String(1 - share)}`;
}

/**
 * How far one step of something long has come: a ring of dashes that closes, turns or fills, and
 * ends in a tick or a cross. For steps under each other, such as an import or a pay run.
 */
export function StatusMark(props: {
  status: StepStatus;
  /** From 0 to 1, where that is known. Without it the ring turns. */
  progress?: number;
  label: string;
  /** The state in words, for a screen reader: "Done". */
  said: string;
}): JSX.Element {
  return (
    <span class="inline-flex items-start gap-3">
      <span class="flex h-lh shrink-0 items-center">
        <svg
          viewBox="0 0 24 24"
          aria-hidden="true"
          data-status={props.status}
          data-turns={props.status === "running" && props.progress === undefined ? "" : undefined}
          class={["status-mark size-5", INK[props.status]]}
        >
          <circle cx="12" cy="12" r="9" pathLength="1" />
          <circle
            cx="12"
            cy="12"
            r="9"
            pathLength="1"
            stroke-dasharray={dashes(props.status, props.progress)}
          />
          <path d="M8 12.25 10.75 15 16 9.25" pathLength="1" />
          <path d="M9 9 15 15M15 9 9 15" pathLength="1" />
        </svg>
      </span>
      <span class={{ "text-ink-2": props.status === "pending" || props.status === "cancelled" }}>
        {props.label}
      </span>
      <span class="sr-only">{props.said}</span>
    </span>
  );
}
