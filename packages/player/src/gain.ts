/** The loudness that voices are brought down to (`PB-28`, S34). */
const TARGET_LUFS = -20;

/**
 * How loud a file is played, from 0 to 1 (`PB-4`, `PB-18`): evened out, then the mix of the
 * setup, then the volume of the listener. Never above 1, so that nothing is made louder.
 */
export const gainOf = (loudness_lufs: number, layer_pct: number, player_pct: number): number =>
  10 ** (Math.min(0, TARGET_LUFS - loudness_lufs) / 20) * (layer_pct / 100) * (player_pct / 100);
