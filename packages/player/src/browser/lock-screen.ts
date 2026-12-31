import type { PageEvent } from "../state";
import type { View } from "../view";

/** The place on the lock screen goes on by itself. It is set again once it is off by so much. */
const OFF_BY_MS = 1_000;

/** When nothing has been heard for so long, the place is taken away: the system would let it run. */
const SILENT_MS = 1_000;

/** What the page says of a view in its language (`PB-27`): Surah and Ayah, language, voices. */
export interface Words {
  title: string;
  artist: string;
  album: string;
}

export interface LockScreen {
  /** After every change of the player. */
  show: (view: View) => void;
}

/**
 * The controls of the system: lock screen, headphones, keyboard. They show the words of the page
 * and our icon, never the picture of a person or a cover.
 */
export function createLockScreen({
  send,
  words,
  icons,
}: {
  send: (event: PageEvent) => void;
  words: (view: View) => Words | null;
  icons: MediaImage[];
}): LockScreen {
  if (!("mediaSession" in navigator)) return { show: () => {} };
  const session = navigator.mediaSession;
  const actions: [MediaSessionAction, MediaSessionActionHandler | null][] = [
    ["play", () => send({ type: "play" })],
    ["pause", () => send({ type: "pause" })],
    ["stop", () => send({ type: "pause" })],
    ["previoustrack", () => send({ type: "previous" })],
    ["nexttrack", () => send({ type: "next" })],
    [
      "seekto",
      ({ seekTime }) => {
        if (seekTime !== undefined) send({ type: "seek_file", ms: seekTime * 1_000 });
      },
    ],
    // An iPhone shows these in the place of the two for the passages, if it may.
    ["seekbackward", null],
    ["seekforward", null],
  ];
  function offer(): void {
    for (const [action, handler] of actions) {
      try {
        session.setActionHandler(action, handler);
      } catch {
        // This browser does not know the button.
      }
    }
  }
  offer();

  let shown = "";
  let place = { of: "", at: 0, when: 0 };
  let silent: ReturnType<typeof setTimeout> | undefined;
  let isTakenAway = false;

  function showWords(view: View): void {
    const says = view.status === "empty" ? null : words(view);
    const key = JSON.stringify(says);
    if (key === shown) return;
    shown = key;
    session.metadata = says && new MediaMetadata({ ...says, artwork: icons });
  }

  function showPlace({ file_ms, reading, status, playing, heard: isMoving }: View): void {
    const isSilent = playing && !isMoving;
    if (!isSilent) {
      clearTimeout(silent);
      silent = undefined;
      isTakenAway = false;
    } else
      silent ??= setTimeout(() => {
        place = { of: "", at: 0, when: 0 };
        isTakenAway = true;
        session.setPositionState();
      }, SILENT_MS);
    if (isTakenAway) return;
    const of = file_ms && reading ? `${reading.track.url} ${status} ${isMoving}` : "";
    const now = performance.now();
    const expected = place.at + (isMoving ? now - place.when : 0);
    const off_by = Math.abs((file_ms?.at ?? 0) - expected);
    if (of === place.of && off_by <= (isMoving ? OFF_BY_MS : 0)) return;
    // An iPhone takes the buttons only from who is already heard.
    if (of !== place.of && isMoving) offer();
    place = { of, at: file_ms?.at ?? 0, when: now };
    if (!file_ms || file_ms.length <= 0) session.setPositionState();
    else
      session.setPositionState({
        duration: file_ms.length / 1_000,
        position: Math.min(file_ms.at, file_ms.length) / 1_000,
        playbackRate: 1,
      });
  }

  return {
    show(view) {
      const { status, playing } = view;
      showWords(view);
      showPlace(view);
      if (status === "empty") session.playbackState = "none";
      else session.playbackState = playing && status !== "stuck" ? "playing" : "paused";
    },
  };
}
