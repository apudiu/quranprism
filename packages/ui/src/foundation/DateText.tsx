import type { JSX } from "@solidjs/web";
import { Show } from "solid-js";

import { Skeleton } from "../feedback/Skeleton";
import { useUi } from "../provider";
import { clocksDiffer, formatDate, formatTime, needsZone, zoneCity } from "./moment";

/**
 * A date: "5 Dec 2026", or "Sat 5 Dec" with `weekday`, for lists inside the
 * current year. The value is a calendar date, or a moment, whose day depends on
 * the zone.
 */
export function DateText(props: {
  value: string | null | undefined;
  weekday?: boolean;
  /** For a moment. That of the page, unless the record has its own. */
  zone?: string;
}): JSX.Element {
  const ui = useUi();
  const zone = (): string | undefined => props.zone ?? ui.zone;
  return (
    <Show when={props.value}>
      {(value) => (
        <Show
          when={!needsZone(value()) || zone()}
          fallback={<Skeleton class="inline-block w-20" />}
        >
          <time datetime={value()} class="figures whitespace-nowrap">
            {formatDate(value(), ui.locale, { zone: zone(), weekday: props.weekday })}
          </time>
        </Show>
      )}
    </Show>
  );
}

/**
 * A time of day: "9:21 am", in the zone where it happened. A reader whose own
 * clock differs is told which zone it is. Until the zone is known there is no
 * time, only its place: a guess could be hours off.
 */
export function TimeText(props: { value: string | null | undefined; zone?: string }): JSX.Element {
  const ui = useUi();
  const zone = (): string | undefined => props.zone ?? ui.zone;
  const elsewhere = (value: string, at: string): boolean => {
    const own = ui.browserZone();
    return own !== undefined && clocksDiffer(value, at, own);
  };
  return (
    <Show when={props.value}>
      {(value) => (
        <Show when={zone()} fallback={<Skeleton class="inline-block w-16" />}>
          {(at) => (
            <time datetime={value()} class="figures whitespace-nowrap">
              {formatTime(value(), ui.locale, at())}
              <Show when={elsewhere(value(), at())}>
                <span class="text-ink-3"> {zoneCity(at())}</span>
              </Show>
            </time>
          )}
        </Show>
      )}
    </Show>
  );
}
