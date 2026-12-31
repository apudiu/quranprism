/** After so long a file that did not come is asked for again, and only so many times. */
const AGAIN_MS = 5_000;
const TRIES = 3;
/**
 * A bigger file is played from its address (S85): WebKit begins files of more than 2 MB that lie in
 * memory with a piece from their middle or their end, and a wrong beginning is worse than a gap.
 */
const BIG_BYTES = 1_000_000;

type Kept = { url: string; src: string };

/**
 * Fetches the file that comes next, whole and without a sound, so that it can follow at once and
 * needs no network by then. It keeps two files at most: the one that is in use, and the next.
 */
export class Ahead {
  #used: Kept | null = null;
  #ready: Kept | null = null;
  #wanted: { url: string; tries: number; not_before: number } | null = null;
  #fetching: AbortController | null = null;

  /** This file probably comes next. It is fetched as soon as somebody says `start`. */
  name(url: string): void {
    if (this.#wanted?.url === url) return;
    this.#stop();
    this.#wanted = { url, tries: 0, not_before: 0 };
    if (this.#ready && this.#ready.url !== url) this.#ready = drop(this.#ready);
  }

  /** Called often: whenever the line has nothing better to do. */
  start(): void {
    const wanted = this.#wanted;
    if (!wanted || this.#fetching || wanted.tries >= TRIES) return;
    if (this.has(wanted.url) || performance.now() < wanted.not_before) return;
    wanted.tries += 1;
    void this.#fetch(wanted);
  }

  /** The address under which a file lies in memory, for the element. Null: it is not there. */
  take(url: string): string | null {
    // The line belongs to what is heard now.
    this.#stop();
    this.#wanted = null;
    if (this.#used?.url === url) return this.#used.src;
    this.#used = drop(this.#used);
    if (this.#ready?.url !== url) return null;
    this.#used = this.#ready;
    this.#ready = null;
    return this.#used.src;
  }

  /** This file could not be played: next time it comes from its address. */
  forget(url: string): void {
    if (this.#used?.url === url) this.#used = drop(this.#used);
    if (this.#ready?.url === url) this.#ready = drop(this.#ready);
  }

  /** It is in memory. */
  has(url: string): boolean {
    return this.#used?.url === url || this.#ready?.url === url;
  }

  #stop(): void {
    this.#fetching?.abort();
    this.#fetching = null;
  }

  async #fetch(wanted: { url: string; tries: number; not_before: number }): Promise<void> {
    const mine = new AbortController();
    this.#fetching = mine;
    try {
      const answer = await fetch(wanted.url, { signal: mine.signal, credentials: "omit" });
      if (!answer.ok) throw new Error(`${answer.status}`);
      const isBig = Number(answer.headers.get("Content-Length")) > BIG_BYTES;
      const file = isBig ? null : await answer.blob();
      if (this.#fetching !== mine) return;
      if (!file || file.size > BIG_BYTES) {
        mine.abort();
        wanted.tries = TRIES;
        return;
      }
      this.#ready = { url: wanted.url, src: URL.createObjectURL(file) };
    } catch {
      // Nothing is lost: the element asks for it itself when its turn comes, and says what is wrong.
      wanted.not_before = performance.now() + AGAIN_MS;
    } finally {
      if (this.#fetching === mine) this.#fetching = null;
    }
  }
}

function drop(kept: Kept | null): null {
  if (kept) URL.revokeObjectURL(kept.src);
  return null;
}
