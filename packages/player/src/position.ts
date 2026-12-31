import type { Position } from "./contracts";
import type { Sound } from "./plan";
import type { State } from "./state";

/** The Ayah and the file somebody is at, in the part that is playing. */
export function placeOf(
  state: State,
): Omit<Position, "item_index" | "surah" | "updated_at"> | null {
  const { setup, passage, queue, at, target } = state;
  const part = state.parts[state.part];
  if (!setup || !part) return null;
  const language = setup.layers[0]?.language ?? "";
  const startOf = (
    ayah: number,
    { from, to } = { from: ayah, to: ayah },
  ): ReturnType<typeof placeOf> => ({
    ayah,
    language,
    reciter: null,
    offset_ms: 0,
    passage_from: from,
    passage_to: to,
  });
  if (passage) {
    const current = queue[at];
    // The Bismillah is no Ayah: who stops in it begins with the head of the Surah again.
    if (passage.from === 0) return startOf(part.from);
    // Without a file the passage starts at its beginning. So it does if nothing of it was heard,
    // and if the order was changed since: whoever goes on in a file takes what stands before it
    // for heard, but here some of that is still to come (S70).
    const turnOf = (of: string): number => setup.layers.findIndex((layer) => layer.language === of);
    const isUntouched = at === 0 && state.offset_ms === 0;
    const isOutOfTurn = (sound: Sound): boolean =>
      current !== undefined &&
      turnOf(sound.language) >= 0 &&
      turnOf(sound.language) < turnOf(current.language);
    if (!current || isUntouched || queue.slice(at + 1).some(isOutOfTurn))
      return startOf(passage.from, passage);
    return {
      ayah: current.from,
      language: current.language,
      reciter: current.reciter,
      offset_ms: Math.round(state.offset_ms),
      passage_from: passage.from,
      passage_to: passage.to,
    };
  }
  if (!target || target.ayah === "first") return startOf(part.from);
  if (target.ayah === "last") return startOf(part.to);
  const { ayah, reciter, offset_ms, passage: known } = target;
  if (target.language === null || !known) return startOf(ayah);
  const { from: passage_from, to: passage_to } = known;
  return { ayah, language: target.language, reciter, offset_ms, passage_from, passage_to };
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
