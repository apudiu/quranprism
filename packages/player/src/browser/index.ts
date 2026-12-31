import type { AudioOutput } from "../output";
import { BrowserOutput } from "./output";

export { createLockScreen } from "./lock-screen";
export type { LockScreen, Words } from "./lock-screen";

/** So long an iPhone may pretend that the volume was set. */
const PRETENDS_MS = 50;

/**
 * Makes the one audio element of the page, which stays in it. Call it once, before the tap that
 * is to start the sound: it takes a moment, and a browser allows a sound only shortly after a tap.
 */
export async function createBrowserOutput(): Promise<AudioOutput> {
  const audio = document.createElement("audio");
  audio.preload = "auto";
  document.body.append(audio);
  // An iPhone then takes it for music: it goes on with a locked screen and with the ring off.
  const { audioSession } = navigator as { audioSession?: { type: string } };
  if (audioSession) audioSession.type = "playback";
  return new BrowserOutput(audio, await canSetVolume(audio));
}

/**
 * Tried out, not read from the name of the browser. Since iOS 15 the element first says that it
 * worked, and goes back a moment later.
 */
async function canSetVolume(audio: HTMLAudioElement): Promise<boolean> {
  audio.volume = 0.5;
  await new Promise((done) => setTimeout(done, PRETENDS_MS));
  const isSet = audio.volume === 0.5;
  audio.volume = 1;
  return isSet;
}
