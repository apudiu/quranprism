import type { OutputCommand, Report } from "./state";

/**
 * What makes the sound (S16). It holds exactly one sound or one silence; `load` and `silence`
 * put a new one in the place of the old, and only then does the old number say nothing more.
 * It may fetch the file of `prepare` beside it, without a sound.
 *
 * - After `play` it reports `time` a few times each second, `ended` once at the end, `failed`
 *   if a file does not come (also if it stalls for long), `waiting` if it stands still until more
 *   of it is there, and `interrupted` if the system or the browser stops it.
 * - A silence is played like a file, because browsers in the background put timers to sleep.
 * - A `load` of the file that is in place is a jump inside it.
 */
export interface AudioOutput {
  /** False on an iPhone: then `gain` is always null, and no volume control is shown. */
  readonly can_set_volume: boolean;
  do(command: OutputCommand): void;
  /** Called once, before the first command. Reports may also come while a command runs. */
  listen(report: (report: Report) => void): void;
}
