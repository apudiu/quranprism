/** So few that ten seconds weigh 80 kB, and still a rate that every browser plays. */
const RATE = 8_000;
const HEADER = 44;
/** In a sound of 8 bits the middle is silent, not zero. */
const SILENT = 128;

/**
 * A sound file with nothing in it, of exactly this length (`PB-22`). It ends like any other file,
 * also where timers sleep.
 */
export function silenceOf(ms: number): Blob {
  const samples = Math.max(1, Math.round((ms * RATE) / 1_000));
  const bytes = new Uint8Array(HEADER + samples).fill(SILENT, HEADER);
  const view = new DataView(bytes.buffer);
  const write = (at: number, word: string): void => {
    for (let i = 0; i < word.length; i++) view.setUint8(at + i, word.charCodeAt(i));
  };
  write(0, "RIFF");
  view.setUint32(4, HEADER - 8 + samples, true);
  write(8, "WAVEfmt ");
  view.setUint32(16, 16, true); // the length of this part
  view.setUint16(20, 1, true); // not compressed
  view.setUint16(22, 1, true); // one channel
  view.setUint32(24, RATE, true);
  view.setUint32(28, RATE, true); // bytes in a second
  view.setUint16(32, 1, true); // bytes in a sample
  view.setUint16(34, 8, true); // bits in a sample
  write(36, "data");
  view.setUint32(40, samples, true);
  return new Blob([bytes], { type: "audio/wav" });
}
