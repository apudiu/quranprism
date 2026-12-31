import type { Setup } from "./contracts";
import type { Voice } from "./plan";
import type { Slot, Surah } from "./state";

const NO_RECITER: Slot = { state: "missing", why: "no_reciter" };

export const reciterFor = (setup: Setup, surah: number, language: string): string | null =>
  setup.reciters[surah]?.[language] ?? null;

export const keyFor = (language: string, reciter: string): string => `${language}/${reciter}`;

/** The slots of the setup, in the order of the stack. Undefined: nobody asked yet. */
export const slotsOf = (
  setup: Setup,
  { surah, slots }: Surah,
): { language: string; reciter: string | null; slot: Slot | undefined }[] =>
  setup.layers.map(({ language }) => {
    const reciter = reciterFor(setup, surah, language);
    const slot = reciter === null ? NO_RECITER : slots[keyFor(language, reciter)];
    return { language, reciter, slot };
  });

/** Every language has its answer, or it is known that there is none. */
export const isSettled = (setup: Setup, surah: Surah): boolean =>
  slotsOf(setup, surah).every(({ slot }) => slot?.state === "ready" || slot?.state === "missing");

export const voicesOf = (setup: Setup, surah: Surah): Voice[] =>
  slotsOf(setup, surah).flatMap(({ slot }) => (slot?.state === "ready" ? [slot.voice] : []));
