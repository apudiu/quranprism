import type { Position } from "./contracts";
import { partsOf } from "./plan";
import type { State } from "./state";
import { reciterFor } from "./surah";

/**
 * Where somebody goes on later (`PB-11`), and whose file the offset belongs to. Null before
 * anything was opened. After the end it is the beginning again.
 */
export function positionOf(
  state: State,
  now: number,
): { position: Position; reciter: string | null } | null {
  const { setup, passage, queue, at, target } = state;
  if (!setup) return null;
  const isFinished = state.doing.kind === "finished";
  const part = isFinished ? partsOf(setup)[0] : state.parts[state.part];
  if (!part) return null;
  const first = setup.layers[0]?.language ?? "";

  let ayah = part.from;
  let language = first;
  let offset_ms = 0;
  const current = queue[at];
  if (isFinished) {
    // The beginning, as it stands above.
  } else if (passage && current) {
    // The Bismillah is no Ayah: who stops in it begins with the head of the Surah again.
    ayah = current.from || 1;
    if (current.from > 0) ({ language } = current);
    if (current.from > 0) offset_ms = Math.round(state.offset_ms);
  } else if (target) {
    ayah = typeof target.ayah === "number" ? target.ayah : target.ayah === "last" ? part.to : ayah;
    language = target.language ?? first;
    offset_ms = target.offset_ms;
  }
  return {
    position: {
      item_index: part.item,
      surah: part.surah,
      ayah,
      language,
      offset_ms,
      updated_at: new Date(now).toISOString(),
    },
    reciter: reciterFor(setup, part.surah, language),
  };
}
