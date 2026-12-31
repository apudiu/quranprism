import type { Position } from "./contracts";
import type { State } from "./state";
import { reciterFor } from "./surah";

/** The Ayah and the file somebody is at, in the part that is playing. */
export function placeOf(
  state: State,
): Pick<Position, "ayah" | "language" | "reciter" | "offset_ms"> | null {
  const { setup, passage, queue, at, target } = state;
  const part = state.parts[state.part];
  if (!setup || !part) return null;
  const language = setup.layers[0]?.language ?? "";
  const startOf = (ayah: number): ReturnType<typeof placeOf> => ({
    ayah,
    language,
    reciter: reciterFor(setup, part.surah, language),
    offset_ms: 0,
  });
  if (passage) {
    const current = queue[at];
    // The Bismillah is no Ayah: who stops in it begins with the head of the Surah again.
    if (!current || current.from === 0) return startOf(Math.max(1, passage.from));
    return {
      ayah: current.from,
      language: current.language,
      reciter: current.reciter,
      offset_ms: Math.round(state.offset_ms),
    };
  }
  if (!target || target.ayah === "first") return startOf(part.from);
  if (target.ayah === "last") return startOf(part.to);
  if (target.language === null) return startOf(target.ayah);
  const { ayah, reciter, offset_ms } = target;
  return { ayah, language: target.language, reciter, offset_ms };
}

/** Where somebody goes on later (`PB-11`). After the end it is the beginning again. */
export function positionOf(state: State, now: number): Position | null {
  const isFinished = state.doing.kind === "finished";
  const at = isFinished ? { ...state, part: 0, passage: null, target: null } : state;
  const place = placeOf(at);
  const part = at.parts[at.part];
  if (!place || !part) return null;
  return {
    item_index: part.item,
    surah: part.surah,
    ...place,
    updated_at: new Date(now).toISOString(),
  };
}
