/**
 * What comes in from the API and what is kept, exactly as `tasks/plans/V1-CONTRACTS.md` 5 has
 * it. Nothing else in this package says how the API looks, so that the types of the generated
 * client can take the place of this file.
 */

export interface Run {
  k: "text" | "added" | "note" | "label";
  s: string;
}

export interface Track {
  ayah_from: number;
  ayah_to: number;
  duration_ms: number;
  loudness_lufs: number;
  true_peak_db: number;
  url: string;
  /** Null for Arabic, whose text has an address of its own. */
  text: { runs: Run[]; notes: { marker: string; text: string }[] } | null;
}

export interface Reciter {
  slug: string;
  name: string | null;
  language: string;
  style: string | null;
  translator: string | null;
  edition: string | null;
  publisher: string | null;
  credit: string | null;
  reads_added: boolean;
}

/** One Reciter's Surah: audio and text together, so that they cannot differ. */
export interface SurahAnswer {
  reciter: Reciter;
  surah: number;
  text_version: { id: string; version: string; sha256: string } | null;
  /** Changes whenever anything in the answer does. */
  version: string;
  bismillah: Track | null;
  tracks: Track[];
}

export interface Item {
  surah_from: number;
  ayah_from: number;
  surah_to: number;
  ayah_to: number;
}

export interface Layer {
  language: string;
  volume_pct: number;
}

/** What is played: the same for quick listen, playlists and links. */
export interface Setup {
  items: Item[];
  /** Arabic first if it is there, each language once. A language that is off is not in it. */
  layers: Layer[];
  /** Surah, then language, then the slug of the Reciter. */
  reciters: Record<string, Record<string, string>>;
  pause_language_ms: number;
  pause_passage_ms: number;
}

/** Where somebody stopped (`PB-11`). */
export interface Position {
  item_index: number;
  surah: number;
  ayah: number;
  language: string;
  /** Whose file the offset belongs to. Null if nobody knows: then the passage starts anew. */
  reciter: string | null;
  offset_ms: number;
  /**
   * The passage it was taken in (S70). Null if nobody knows: then the passage starts anew, since
   * nobody can tell what of it was heard.
   */
  passage_from: number | null;
  passage_to: number | null;
  updated_at: string;
}
