const NAME = "qp.player";

/** Who plays, and since when. Of two that begin in the same moment the number decides. */
interface Turn {
  at: number;
  by: number;
}

/**
 * Two tabs of the site do not sound at once (S86): who begins to play tells the others, and they
 * stop. Where the browser has no way to tell them, each tab goes on by itself.
 */
export class Tabs {
  readonly #by = Math.random();
  readonly #stop: () => void;
  #channel: BroadcastChannel | null = null;
  #mine: Turn | null = null;
  /** The clock of the machine may be set back: a new turn is always later than what was heard of. */
  #latest = 0;

  constructor(stop: () => void) {
    this.#stop = stop;
    this.open();
  }

  open(): void {
    if (this.#channel || typeof BroadcastChannel === "undefined") return;
    this.#channel = new BroadcastChannel(NAME);
    this.#channel.addEventListener("message", ({ data }) => this.#hear(data as Turn));
  }

  /** A page that was left and may come back must not be reached: a browser would drop it. */
  close(): void {
    this.#channel?.close();
    this.#channel = null;
  }

  /** The listener pressed play here. From one file to the next it stays the same turn. */
  begin(): void {
    if (this.#mine) return;
    this.#latest = Math.max(Date.now(), this.#latest + 1);
    this.#mine = { at: this.#latest, by: this.#by };
    this.#channel?.postMessage(this.#mine);
  }

  end(): void {
    this.#mine = null;
  }

  #hear(other: Turn): void {
    this.#latest = Math.max(this.#latest, other.at);
    const mine = this.#mine;
    if (!mine) return;
    if (other.at > mine.at || (other.at === mine.at && other.by > mine.by)) {
      this.#mine = null;
      this.#stop();
    }
    // The other one began a moment earlier and may not have heard of this one.
    else this.#channel?.postMessage(mine);
  }
}
