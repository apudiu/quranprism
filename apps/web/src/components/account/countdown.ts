import { createEffect, createSignal, type Accessor } from "solid-js";

/**
 * Seconds that are left, by the clock: a phone that slept in between has waited all the same. Started
 * with 0 it ends.
 */
export function useCountdown(): [left: Accessor<number>, start: (seconds: number) => void] {
  const [end, setEnd] = createSignal(0);
  const [left, setLeft] = createSignal(0);
  createEffect(end, (at) => {
    if (at === 0) return void setLeft(0);
    const look = (): void => {
      const now = Math.max(0, Math.ceil((at - Date.now()) / 1_000));
      setLeft(now);
      if (now === 0) clearInterval(timer);
    };
    const timer = setInterval(look, 1_000);
    look();
    return () => clearInterval(timer);
  });
  return [left, (seconds) => void setEnd(seconds > 0 ? Date.now() + seconds * 1_000 : 0)];
}
