import type { JSX } from "@solidjs/web";
import { onSettled } from "solid-js";

/** How often it was made on this page. It has to stay at one: with another one the sound stops. */
let made = 0;

/**
 * Where the player will stand (W2). It takes no room and says nothing yet; what counts is where it
 * is in App.tsx, and App.test.tsx watches over that.
 */
export function PlayerPlace(): JSX.Element {
  let place: HTMLDivElement | undefined;
  onSettled(() => {
    place!.dataset.made = String(++made);
  });
  return (
    <div ref={(el) => (place = el)} data-player="" class="cover border-t-2 border-gold" hidden />
  );
}
