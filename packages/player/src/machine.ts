import { ayahsOf, faultIn, isAyah, readPosition, readSetup, readVolume } from "./check";
import type { Position, Setup, SurahAnswer } from "./contracts";
import { gainOf } from "./gain";
import { partsOf, pauseBetween, planOf, soundsIn, voiceOf, whole } from "./plan";
import type { Part, Passage, Sound } from "./plan";
import { positionOf } from "./position";
import { EFFORT } from "./state";
import type {
  AskCommand,
  Command,
  Event,
  NoAnswer,
  Repeat,
  RepeatChoice,
  Slot,
  State,
  Surah,
  Target,
  Trouble,
} from "./state";
import { isSettled, keyFor, reciterFor, slotsOf, voicesOf } from "./surah";

/** Before a file is tried again, and before the API is asked again without a network. */
const FILE_WAITS_MS = [1_000, 3_000];
const NETWORK_WAITS_MS = [2, 4, 8, 15, 30, 30, 30, 60, 60, 60].map((seconds) => seconds * 1_000);
/** A file that came this much further since it failed gets all its tries again. */
const CAME_FURTHER_MS = 1_000;
/** So long before the end of a Surah the next one is asked for. */
const ASK_AHEAD_MS = 120_000;
/** `PB-13`. */
const WRITE_EVERY_MS = 5_000;
/** After so long "previous" starts the passage again, as players do. */
const AGAIN_AFTER_MS = 3_000;

const JUMPS = new Set<Event["type"]>([
  ...(["next", "previous", "go", "seek_surah", "seek_file", "skip", "anew"] as const),
]);

/** A copy of the state that one event works on. Its values are replaced, never changed inside. */
interface Draft extends State {
  setup: Setup;
  io: { now: number; out: Command[] };
}

/**
 * One event in, the next state and what is to be done out. `now` is the time in milliseconds
 * since 1970; the player has no other clock.
 */
export function step(
  state: State,
  event: Event,
  now: number,
): { state: State; commands: Command[] } {
  if (event.type === "volume") return setVolume(state, event.volume);
  if (event.type !== "open" && !state.setup) return { state, commands: [] };
  const setup =
    event.type === "open" || event.type === "setup" ? checked(event.setup) : state.setup;
  if (!setup) return { state, commands: [] };

  const d: Draft = { ...state, setup, io: { now, out: [] } };
  if (!handle(d, event, state.setup ?? setup)) return { state, commands: [] };
  // Who does not play writes nothing by the clock, so a jump has to be written at once.
  const hasWritten = d.io.out.some(({ type }) => type === "write");
  if (JUMPS.has(event.type) && !d.playing && !hasWritten) write(d);
  if (event.type !== "time") prepare(d);
  const { io, ...next } = d;
  return { state: next, commands: io.out };
}

function checked(setup: Setup): Setup {
  const read = readSetup(setup);
  // Whoever sends a setup has read it with readSetup. What plays goes on.
  if (!read) throw new Error("this setup cannot be played");
  return read;
}

/** False if the event has nothing to say to this state, such as an answer to an old number. */
function handle(d: Draft, event: Event, before: Setup): boolean {
  switch (event.type) {
    case "open":
      open(d, readPosition(event.position));
      return true;
    case "setup":
      changeSetup(d, before);
      return true;
    case "play":
      return play(d);
    case "pause":
      return pause(d);
    case "next":
      return goNext(d);
    case "previous":
      return goPrevious(d);
    case "go":
      return go(d, event.item, event.surah, event.ayah);
    case "seek_surah":
      return seekSurah(d, event.ms);
    case "seek_file":
      return seekFile(d, event.ms);
    case "repeat":
      return setRepeat(d, event.repeat);
    case "sleep":
      return setSleep(d, event.sleep);
    case "retry":
      return retry(d);
    case "online":
      return online(d);
    case "skip":
      return skip(d);
    case "anew":
      if (!d.here) return false;
      d.here = null;
      enterPart(d, d.part, startOf());
      return true;
    case "answer":
      return answered(d, event.n, event.answer);
    case "no_answer":
      return answered(d, event.n, event.why);
    case "time":
      return heardUntil(d, event.n, event.offset_ms);
    case "ended":
      return ended(d, event.n);
    case "failed":
      return failed(d, event.n);
    case "waiting":
      if (d.doing.kind !== "sound" || d.doing.n !== event.n || !d.doing.started) return false;
      d.doing = { ...d.doing, started: false };
      return true;
    case "interrupted": {
      const inPlace = d.doing.kind === "sound" || d.doing.kind === "silence" ? d.doing.n : null;
      return inPlace === event.n && pause(d);
    }
    case "volume":
      return false;
  }
}

// ---------------------------------------------------------------- what the listener does

const startOf = (pause_ms = 0): Target => ({
  ayah: "first",
  language: null,
  reciter: null,
  offset_ms: 0,
  passage: null,
  pause_ms,
  head: true,
});

function open(d: Draft, position: Position | null): void {
  d.parts = partsOf(d.setup);
  d.here = null;
  d.ahead = null;
  d.playing = false;
  if (d.repeat.mode === "range") d.repeat = { mode: "off", left: null };
  againFromHere(d);
  if (!position) return enterPart(d, 0, startOf());
  const { surah, ayah, language, reciter, offset_ms, passage_from, passage_to } = position;
  const passage =
    passage_from === null || passage_to === null ? null : { from: passage_from, to: passage_to };
  const part = partOf(d.parts, position, passage ?? { from: 1, to: ayahsOf(surah) });
  if (part < 0) return enterPart(d, 0, startOf());
  enterPart(d, part, { ...startOf(), ayah, language, reciter, offset_ms, passage });
}

/**
 * The part that a position belongs to. Its item, if that has something of the passage: joined
 * Ayahs may have brought the Ayah in. If not, the items were changed since, and another one may
 * have it. This is the only place where the player looks for another item by itself.
 */
function partOf(
  parts: Part[],
  { item_index, surah, ayah }: Position,
  passage: { from: number; to: number },
): number {
  const found = findPart(parts, item_index, surah, passage.from, passage.to);
  if (parts[found]?.item === item_index) return found;
  const other = findPart(parts, item_index, surah, ayah, ayah);
  if (other >= 0) return other;
  return parts.findIndex((part) => part.item === item_index && part.surah === surah);
}

/** The part with one of these Ayahs, in this item if it has them. */
function findPart(parts: Part[], item: number, surah: number, from: number, to: number): number {
  const has = (part: Part): boolean => part.surah === surah && part.from <= to && part.to >= from;
  const found = parts.findIndex((part) => part.item === item && has(part));
  return found >= 0 ? found : parts.findIndex(has);
}

/** The setup was changed while it is in use: the player stays at the passage. */
function changeSetup(d: Draft, before: Setup): void {
  const old = d.parts[d.part];
  d.parts = partsOf(d.setup);
  if (!old || !d.here) return enterPart(d, 0, startOf());
  const ayah = d.target?.ayah;
  const { from, to } = ownOf(
    old,
    d.passage ?? (typeof ayah === "number" ? { from: ayah, to: ayah } : old),
  );
  const part = findPart(d.parts, old.item, old.surah, from, to);
  if (part < 0) {
    // What was playing is not in it any more.
    const item = d.parts.findIndex(({ item: of }) => of === old.item);
    return enterPart(d, Math.max(0, item), startOf());
  }
  if (d.doing.kind === "finished") return enterPart(d, 0, startOf());

  d.part = part;
  const current = d.queue[d.at];
  if (current && d.can_set_volume && d.doing.kind === "sound") {
    const gain = gainFor(d, current);
    const was = gainFor({ ...d, setup: before }, current);
    if (gain !== null && gain !== was) d.io.out.push({ type: "gain", gain });
  }
  if (!d.passage) return hold(d);
  ask(d, d.here);
  if (isSettled(d.setup, d.here)) return settle(d);
  const goesOn =
    current !== undefined &&
    d.setup.layers.some(({ language }) => language === current.language) &&
    reciterFor(d.setup, old.surah, current.language) ===
      reciterFor(before, old.surah, current.language) &&
    (d.doing.kind === "sound" || d.doing.kind === "silence");
  if (goesOn) askAhead(d);
  else hold(d);
}

function setVolume(state: State, volume: number): { state: State; commands: Command[] } {
  if (!Number.isFinite(volume)) return { state, commands: [] };
  const next = { ...state, volume: readVolume(volume) };
  const current = next.queue[next.at];
  const gain =
    next.setup && current && next.doing.kind === "sound"
      ? gainFor({ ...next, setup: next.setup }, current)
      : null;
  return { state: next, commands: gain === null ? [] : [{ type: "gain", gain }] };
}

function play(d: Draft): boolean {
  if (d.playing && !d.trouble) return false;
  d.playing = true;
  // Somebody who starts again after the time is up wants to listen.
  if (typeof d.sleep === "object" && d.sleep && d.io.now >= d.sleep.until_ms) d.sleep = null;
  d.io.out.push({ type: "play" });
  if (d.doing.kind === "finished") enterPart(d, 0, startOf());
  else if (d.trouble) retry(d);
  return true;
}

function pause(d: Draft): boolean {
  if (!d.playing) return false;
  d.playing = false;
  d.io.out.push({ type: "pause" });
  write(d);
  return true;
}

/** The listener jumps to a passage of this part. */
function jump(d: Draft, passage: Run): boolean {
  againFromHere(d);
  forget(d);
  leaveRange(d, passage);
  // While an answer is missing, the plan still has the languages of before.
  if (d.here && isSettled(d.setup, d.here)) begin(d, passage, 0);
  else {
    // The new answers may join other Ayahs, so the place is one that the part has itself.
    const ayah = Math.max(passage.from, d.parts[d.part]?.from ?? 1);
    enterPart(d, d.part, { ...startOf(), ayah, head: passage.from === 0 });
  }
  askSkipped(d);
  return true;
}

/** What was heard before a jump says nothing about what comes after it. */
function forget(d: Draft): void {
  d.heard = {};
  d.awake_to = 0;
}

/** Whoever leaves the range by hand is done with it (S58). */
function leaveRange(d: Draft, { from, to }: { from: number; to: number }): void {
  if (d.repeat.mode !== "range") return;
  const run = rangeIn(d, d.repeat);
  if (!run || to < run.first.from || from > run.last.to) d.repeat = { mode: "off", left: null };
}

/** After a jump the passage counts anew. */
function againFromHere(d: Draft): void {
  if (d.repeat.mode === "passage") d.repeat = { ...d.repeat, left: d.repeat.times };
}

function goNext(d: Draft): boolean {
  const { passage } = d;
  const next = passage && d.plan?.passages.find(({ from }) => from > passage.to);
  if (next) return jump(d, next);
  const part = partAfter(d);
  if (part === null) return false;
  againFromHere(d);
  enterPart(d, part, startOf());
  return true;
}

function goPrevious(d: Draft): boolean {
  const { passage, plan } = d;
  if (passage && plan) {
    let heard = d.offset_ms;
    for (const { track } of d.queue.slice(0, d.at)) heard += track.duration_ms;
    const previous = plan.passages.findLast(({ from }) => from < passage.from);
    if (heard >= AGAIN_AFTER_MS || (!previous && d.part === 0))
      return jump(d, wholeRun(d, passage));
    if (previous) return jump(d, previous);
  }
  if (d.part === 0) return false;
  againFromHere(d);
  enterPart(d, d.part - 1, { ...startOf(), ayah: "last" });
  return true;
}

function go(d: Draft, item: number, surah: number, ayah: number): boolean {
  if (!isAyah(surah, ayah)) return false;
  const here = d.parts[d.part];
  // An Ayah that only joined Ayahs brought in is on the page too.
  const isBroughtIn =
    here?.item === item &&
    here.surah === surah &&
    d.plan?.passages.some(({ from, to }) => from <= ayah && ayah <= to);
  const part = findPart(d.parts, item, surah, ayah, ayah);
  if (part < 0 && !isBroughtIn) return false;
  againFromHere(d);
  enterPart(d, isBroughtIn ? d.part : part, { ...startOf(), ayah });
  return true;
}

/** `PB-5`: always the start of a passage, first language, offset 0. */
function seekSurah(d: Draft, ms: number): boolean {
  if (!d.plan || !Number.isFinite(ms)) return false;
  let nearest: Passage | undefined;
  for (const passage of d.plan.passages) {
    if (!nearest || Math.abs(passage.start_ms - ms) < Math.abs(nearest.start_ms - ms))
      nearest = passage;
  }
  return nearest !== undefined && jump(d, nearest);
}

function seekFile(d: Draft, ms: number): boolean {
  const current = d.queue[d.at];
  if (!current || !d.here || !d.plan || !Number.isFinite(ms)) return false;
  if (d.doing.kind !== "sound" && !isSettled(d.setup, d.here)) return false;
  d.offset_ms = Math.min(current.track.duration_ms, Math.max(0, ms));
  start(d, 0);
  return true;
}

function setRepeat(d: Draft, repeat: RepeatChoice): boolean {
  if (repeat.mode === "off" || repeat.mode === "all") {
    d.repeat = { mode: repeat.mode, left: null };
    return true;
  }
  const { times } = repeat;
  if (times !== null && !(Number.isInteger(times) && times >= 1 && times <= 99)) return false;
  if (repeat.mode === "passage") {
    d.repeat = { mode: "passage", times, left: times };
    return true;
  }
  const { from, to } = repeat;
  const run = rangeIn(d, repeat);
  if (!(from <= to) || !run || !d.passage) return false;
  d.repeat = { mode: "range", from, to, times, left: times };
  const isOutside = d.passage.to < run.first.from || d.passage.from > run.last.to;
  if (isOutside || d.doing.kind === "finished") {
    jump(d, run.first);
    if (!d.playing) write(d);
  }
  return true;
}

/** The first and the last passage of a range, of what this part has of it. */
function rangeIn(
  d: Draft,
  range: { from: number; to: number },
): { first: Passage; last: Passage } | null {
  const inside = (d.plan?.passages ?? []).filter(
    ({ from, to }) => from > 0 && to >= range.from && from <= range.to,
  );
  const first = inside[0];
  const last = inside.at(-1);
  return first && last ? { first, last } : null;
}

function setSleep(d: Draft, sleep: { minutes: number } | "surah" | null): boolean {
  if (sleep === null || sleep === "surah") d.sleep = sleep;
  else if (sleep.minutes >= 5 && sleep.minutes <= 120)
    d.sleep = { until_ms: d.io.now + sleep.minutes * 60_000 };
  else return false;
  d.awake_to = 0;
  return true;
}

function retry(d: Draft): boolean {
  if (!d.trouble || !d.here) return false;
  d.effort = { ...EFFORT, from_ms: d.offset_ms };
  if (d.trouble.kind === "nothing_to_play") {
    // Two versions never sound in one Surah: after another one it begins at its start (`CMP-3`).
    const isOther = slotsOf(d.setup, d.here).some(
      ({ slot }) => slot?.state === "missing" && slot.why === "other_version",
    );
    const { surah } = d.here;
    d.here = null;
    if (isOther || !d.passage) enterPart(d, d.part, (!isOther && d.target) || startOf());
    else {
      d.here = { surah, slots: {} };
      hold(d);
    }
  } else if (!isSettled(d.setup, d.here)) hold(d);
  else start(d, 0);
  return true;
}

function online(d: Draft): boolean {
  if (d.trouble?.kind === "network") retry(d);
  else if (!askSkipped(d)) return false;
  return true;
}

/** The listener goes on without what does not come. Nobody else skips an Ayah (`PB-31`). */
function skip(d: Draft): boolean {
  if (!d.trouble || !d.here) return false;
  if (d.trouble.kind === "nothing_to_play") leavePart(d);
  else if (!isSettled(d.setup, d.here)) {
    for (const { language, reciter, slot } of slotsOf(d.setup, d.here)) {
      if (reciter !== null && slot?.state !== "ready" && slot?.state !== "missing")
        setSlot(d, keyFor(language, reciter), { state: "missing", why: "skipped" });
    }
    settle(d);
  } else {
    d.at += 1;
    d.offset_ms = 0;
    onward(d);
  }
  return true;
}

// ---------------------------------------------------------------- the answers of a Surah

/** Goes to a part and begins there as soon as its answers are here. */
function enterPart(d: Draft, part: number, target: Target): void {
  const surah = d.parts[part]?.surah;
  if (surah === undefined) return;
  if (part !== d.part && d.repeat.mode === "range") d.repeat = { mode: "off", left: null };
  d.part = part;
  if (d.here?.surah !== surah) {
    d.here = d.ahead?.surah === surah ? d.ahead : { surah, slots: {} };
    d.ahead = null;
  }
  d.target = target;
  if (d.doing.kind === "finished") d.doing = { kind: "nothing" };
  d.plan = null;
  d.passage = null;
  d.queue = [];
  forget(d);
  d.at = 0;
  d.offset_ms = 0;
  d.effort = EFFORT;
  d.trouble = null;
  hold(d);
  askSkipped(d);
}

/** Waits until every language has its answer. Nothing sounds meanwhile. */
function hold(d: Draft): void {
  if (!d.here) return;
  ask(d, d.here);
  if (isSettled(d.setup, d.here)) return settle(d);
  stop(d);
  d.doing = { kind: "answers" };
  // It is being tried: nobody has to do anything now.
  if (d.trouble) d.trouble = d.trouble.kind === "network" ? { ...d.trouble, stuck: false } : null;
}

function stop(d: Draft): void {
  if (d.doing.kind === "sound" || d.doing.kind === "silence") d.io.out.push({ type: "stop" });
  d.prepared = null;
}

/** Asks for every language of a Surah that has no answer and is not being asked for. */
function ask(d: Draft, surah: Surah): void {
  const slots = { ...surah.slots };
  for (const { language, reciter, slot } of slotsOf(d.setup, surah)) {
    if (reciter === null || (slot && slot.state !== "unanswered")) continue;
    const command = askFor(d, surah.surah, language, reciter);
    slots[keyFor(language, reciter)] = { state: "asked", n: command.n };
  }
  if (surah === d.here) d.here = { ...surah, slots };
  else d.ahead = { ...surah, slots };
}

/**
 * A language that the listener went on without for want of a network is asked for again, and
 * nobody waits for it.
 */
function askSkipped(d: Draft): boolean {
  if (!d.here) return false;
  let hasAsked = false;
  for (const { language, reciter, slot } of slotsOf(d.setup, d.here)) {
    if (reciter === null || slot?.state !== "missing" || slot.why !== "skipped" || slot.n) continue;
    const { n } = askFor(d, d.here.surah, language, reciter);
    setSlot(d, keyFor(language, reciter), { ...slot, n });
    hasAsked = true;
  }
  return hasAsked;
}

function askFor(d: Draft, surah: number, language: string, reciter: string): AskCommand {
  const command: AskCommand = { type: "ask", n: ++d.n, surah, language, reciter };
  d.io.out.push(command);
  return command;
}

function setSlot(d: Draft, key: string, slot: Slot): void {
  if (d.here) d.here = { ...d.here, slots: { ...d.here.slots, [key]: slot } };
}

function answered(d: Draft, n: number, answer: SurahAnswer | NoAnswer): boolean {
  if (d.doing.kind === "asking_again" && d.doing.n === n) {
    answeredAgain(d, answer);
    return true;
  }
  for (const surah of [d.here, d.ahead]) {
    const found = Object.entries(surah?.slots ?? {}).find(
      ([, slot]) => "n" in slot && slot.n === n,
    );
    if (!surah || !found) continue;
    const [key, old] = found;
    // Without an answer, what was left out stays left out.
    const slot: Slot =
      old.state === "missing" && answer === "network"
        ? { state: "missing", why: old.why }
        : read(surah.surah, key, answer);
    const next = { ...surah, slots: { ...surah.slots, [key]: slot } };
    if (surah === d.ahead) {
      d.ahead = next;
      return true;
    }
    d.here = next;
    // Nobody waited for it: the language is off again, or it was left out and still is.
    const isNew = slotsOf(d.setup, next).some((other) => other.slot === slot);
    if (!isNew || (old.state === "missing" && slot.state === "missing")) return true;
    if (isSettled(d.setup, next)) settle(d);
    else if (
      d.doing.kind === "answers" &&
      !slotsOf(d.setup, next).some(({ slot }) => slot?.state === "asked")
    )
      waitForNetwork(d, "answers");
    return true;
  }
  return false;
}

function read(surah: number, key: string, answer: SurahAnswer | NoAnswer): Slot {
  if (answer === "network") return { state: "unanswered" };
  if (typeof answer === "string") return { state: "missing", why: answer };
  const [language = "", slug = ""] = key.split("/");
  const why = faultIn(answer, { surah, language, slug });
  if (why) return { state: "missing", why };
  return { state: "ready", answer, voice: voiceOf(language, answer) };
}

/** All answers of this Surah are here: begin, or fit what is playing to them. */
function settle(d: Draft): void {
  const part = d.parts[d.part];
  if (!d.here || !part) return;
  const voices = voicesOf(d.setup, d.here);
  if (voices.length === 0) {
    // The Surah is not left out in silence: the listener says how to go on. The passage stays
    // as it is, with what was heard of it, for the moment when there is a language again.
    stop(d);
    d.plan = null;
    d.doing = { kind: "stuck" };
    d.trouble = trouble(d, "nothing_to_play", true);
    return;
  }
  const wasLost = d.plan === null;
  d.plan = planOf(voices, part, d.setup);
  if (d.doing.kind === "finished") return;
  if (d.passage && wasLost) comeBack(d, d.passage);
  else if (d.passage) refit(d);
  else arrive(d);
}

function arrive(d: Draft): void {
  const target = d.target ?? startOf();
  const { ayah, language, reciter, offset_ms, pause_ms, head } = target;
  const passages = d.plan?.passages ?? [];
  let passage = passages.at(ayah === "last" ? -1 : 0);
  if (typeof ayah === "number") {
    passage = passageAt(d, target.passage?.from ?? ayah);
    const isSame = passage?.from === target.passage?.from && passage?.to === target.passage?.to;
    // An offset is only good for the file it was taken from (`PB-12`), and only in the same
    // passage was everything before it heard (S70).
    const at = (isSame ? (passage?.sounds ?? []) : []).findIndex(
      (sound) =>
        sound.language === language &&
        sound.reciter === reciter &&
        sound.from <= ayah &&
        ayah <= sound.to &&
        offset_ms < sound.track.duration_ms,
    );
    if (passage && at >= 0) return begin(d, passage, 0, at, offset_ms);
  }
  if (!passage) return;
  leaveRange(d, passage);
  begin(d, (head && passage.from === 1 && passages[0]) || passage, pause_ms);
}

/** The passage of this part that holds an Ayah, or the nearest one. */
const passageAt = (d: Draft, ayah: number): Passage | undefined =>
  d.plan?.passages.find(({ from, to }) => from > 0 && to >= ayah) ?? d.plan?.passages.at(-1);

/**
 * There is a language again. It goes on in the same file of the same passage; if one of the two
 * is another now, the passage starts again (`PB-12`, S70). It stays in its item.
 */
function comeBack(d: Draft, old: { from: number; to: number }): void {
  const current = d.queue[d.at];
  const natural = passageAt(d, old.from);
  if (old.from === 0 || !natural) return refit(d);
  const isSame = natural.from === old.from && natural.to === old.to;
  const isThere = !current || natural.sounds.some((sound) => isSameFile(sound, current));
  if (isSame && isThere) refit(d);
  else startAgain(d, natural);
}

const isSameFile = (a: Sound, b: Sound): boolean =>
  a.language === b.language && a.track.url === b.track.url;

/** From the first Ayah of a passage, because something of it was not heard (S65, S70). */
function startAgain(d: Draft, passage: Passage): void {
  const last = d.queue[d.at] ?? d.queue[d.at - 1];
  const part = d.parts[d.part];
  const isTimeUp = typeof d.sleep === "object" && d.sleep && d.io.now >= d.sleep.until_ms;
  const head = passage.from === 1 ? d.plan?.passages[0] : undefined;
  const isHeadHeard = Object.keys(d.heard).some((language) => sounded(d, language, 0));
  forget(d);
  if (isTimeUp && last && part) d.awake_to = Math.min(part.to, last.to);
  begin(d, (!isHeadHeard && head) || passage, 0);
}

/** What the item itself has of a passage: joined Ayahs and the Bismillah may lie outside of it. */
function ownOf(part: Part, { from, to }: { from: number; to: number }): typeof part {
  const first = Math.min(part.to, Math.max(part.from, from));
  return { ...part, from: first, to: Math.max(first, Math.min(part.to, to)) };
}

/**
 * Fits the passage that is playing to other voices: a language came, went, or has another
 * Reciter. What was heard is not heard again, and what is playing goes on if it is still there.
 */
function refit(d: Draft): void {
  const old = d.passage;
  const part = d.parts[d.part];
  if (!old || !part || !d.here || !d.plan) return;
  const voices = voicesOf(d.setup, d.here);
  const passed = d.queue.slice(0, d.at);
  const current = d.queue[d.at];
  const isCurrent = (sound: Sound | undefined): boolean =>
    sound !== undefined && current !== undefined && isSameFile(sound, current);
  const begun = d.offset_ms > 0 || (d.playing && d.doing.kind === "sound");
  const isRead = begun && soundsIn(voices, old.from, old.to).some(isCurrent);

  // Once something of it was heard, a passage never becomes smaller: if the translation that
  // joined 26 and 27 goes, the Arabic of both was heard already.
  const own = ownOf(part, old).from;
  const natural = d.plan.passages.find(({ from, to }) => from > 0 && from <= own && own <= to);
  const isUntouched = passed.length === 0 && !isRead;
  let run: { from: number; to: number } = old;
  if (old.from > 0) run = isUntouched && natural ? natural : whole(voices, old.from, old.to);

  // It became larger, and what comes before was not heard, because somebody jumped here: it
  // starts at its first Ayah, so that nothing is cut (`PB-20`, S65).
  const isLarger = run.from < old.from || run.to > old.to;
  const last = current ?? passed.at(-1);
  const isHeardSoFar =
    last && ayahsIn(run.from, last.from - 1).every((ayah) => sounded(d, last.language, ayah));
  if (isLarger && natural && !isHeardSoFar) return startAgain(d, natural);

  const isOver = ({ language, from, to }: Sound): boolean =>
    ayahsIn(from, to).every(
      (ayah) =>
        sounded(d, language, ayah) ||
        passed.some((p) => p.language === language && p.from <= ayah && ayah <= p.to),
    );
  const left = soundsIn(voices, run.from, run.to).filter((sound) => !isOver(sound));
  // What is being read goes on; what its language has before that is over by now. Another
  // language whose turn would have been before it is still heard if it was there already, in
  // whatever order it stood. One that was just switched on begins with the next passage (S61).
  const place = begun ? left.findIndex(isCurrent) : -1;
  const now = left[place];
  const late = new Set(
    left
      .slice(0, Math.max(0, place))
      .map(({ language }) => language)
      .filter((language) => !d.languages.includes(language)),
  );
  const others = left.filter((sound, at) => at !== place && !late.has(sound.language));
  const rest = now ? [now, ...others] : left;

  d.passage = { from: run.from, to: run.to };
  d.queue = [...passed, ...rest];
  d.languages = voices.map(({ language }) => language).filter((language) => !late.has(language));
  const goesOn = isCurrent(rest[0]);
  if (!goesOn) {
    d.offset_ms = 0;
    d.trouble = null;
  }
  askAhead(d);
  if (d.doing.kind === "silence" && d.doing.then === "sound" && rest.length > 0) return;
  if (d.doing.kind === "sound" && goesOn) return;
  if (goesOn) start(d, 0);
  else onward(d);
}

/** While a passage plays, the answers for the next Surah are fetched, and only for that one. */
function askAhead(d: Draft): void {
  const { plan, passage } = d;
  const next = partAfter(d);
  const surah = next === null ? undefined : d.parts[next]?.surah;
  if (surah === undefined || surah === d.here?.surah || !plan || !passage) return;
  const at = plan.passages.findIndex(({ to }) => to >= passage.from);
  const left = plan.length_ms - (plan.passages[at]?.start_ms ?? 0);
  if (left > ASK_AHEAD_MS && at < plan.passages.length - 1) return;
  ask(d, d.ahead?.surah === surah ? d.ahead : { surah, slots: {} });
}

// ---------------------------------------------------------------- one sound after the other

type Run = Pick<Passage, "from" | "to" | "sounds">;

/** Whether an Ayah really sounded in a language since the last jump. */
const sounded = (d: Draft, language: string, ayah: number): boolean =>
  (d.heard[language] ?? []).some(({ from, to }) => from <= ayah && ayah <= to);

const ayahsIn = (from: number, to: number): number[] =>
  Array.from({ length: Math.max(0, to - from + 1) }, (_, at) => from + at);

/** A run of Ayahs with all its files, also if it is more than one passage by now. */
const wholeRun = (d: Draft, { from, to }: { from: number; to: number }): Run => ({
  from,
  to,
  sounds: d.here ? soundsIn(voicesOf(d.setup, d.here), from, to) : [],
});

function begin(d: Draft, { from, to, sounds }: Run, pause_ms: number, at = 0, offset_ms = 0): void {
  d.target = null;
  d.passage = { from, to };
  d.queue = sounds;
  d.languages = d.here ? voicesOf(d.setup, d.here).map(({ language }) => language) : [];
  d.at = at;
  d.offset_ms = offset_ms;
  start(d, pause_ms);
  askAhead(d);
}

/** Begins the file in `queue[at]` at `offset_ms`, after a silence. */
function start(d: Draft, pause_ms: number): void {
  d.effort = { ...EFFORT, from_ms: d.offset_ms };
  d.trouble = null;
  if (pause_ms > 0) silence(d, pause_ms, "sound");
  else load(d);
}

function silence(d: Draft, ms: number, then: "sound" | "answers"): void {
  const n = ++d.n;
  d.doing = { kind: "silence", n, then };
  d.io.out.push({ type: "silence", n, ms });
  if (d.playing) d.io.out.push({ type: "play" });
}

function load(d: Draft): void {
  const current = d.queue[d.at];
  if (!current) return;
  const { url, duration_ms } = current.track;
  const n = ++d.n;
  d.doing = { kind: "sound", n, started: false };
  d.prepared = null;
  d.io.out.push({
    type: "load",
    n,
    url,
    offset_ms: d.offset_ms,
    duration_ms,
    gain: gainFor(d, current),
  });
  if (d.playing) d.io.out.push({ type: "play" });
}

function gainFor(
  d: Pick<Draft, "setup" | "volume" | "can_set_volume">,
  sound: Sound,
): number | null {
  if (!d.can_set_volume) return null;
  const layer = d.setup.layers.find(({ language }) => language === sound.language);
  return gainOf(sound.track.loudness_lufs, layer?.volume_pct ?? 100, d.volume);
}

/** Tells the output which file probably comes next. */
function prepare(d: Draft): void {
  if (d.doing.kind !== "sound" || !d.here || !isSettled(d.setup, d.here)) return;
  const url = (d.queue[d.at + 1] ?? firstAfter(d))?.track.url;
  if (url === undefined || url === d.prepared) return;
  d.prepared = url;
  d.io.out.push({ type: "prepare", url });
}

function firstAfter(d: Draft): Sound | undefined {
  const { run, part } = whatFollows(d);
  if (run) return run.sounds[0];
  const next = part === null ? undefined : d.parts[part];
  const surah = [d.here, d.ahead].find((known) => known?.surah === next?.surah);
  if (!next || !surah || !isSettled(d.setup, surah)) return undefined;
  return planOf(voicesOf(d.setup, surah), next, d.setup).passages[0]?.sounds[0];
}

function heardUntil(d: Draft, n: number, offset_ms: number): boolean {
  const current = d.queue[d.at];
  if (d.doing.kind !== "sound" || d.doing.n !== n || !current) return false;
  if (!Number.isFinite(offset_ms)) return false;
  d.offset_ms = Math.min(current.track.duration_ms, Math.max(0, offset_ms));
  d.doing = { kind: "sound", n, started: true };
  d.trouble = null;
  if (d.playing && Math.abs(d.io.now - d.written_ms) >= WRITE_EVERY_MS) write(d);
  return true;
}

function ended(d: Draft, n: number): boolean {
  if ((d.doing.kind !== "sound" && d.doing.kind !== "silence") || d.doing.n !== n) return false;
  if (d.doing.kind === "silence") {
    if (d.doing.then === "sound") load(d);
    else hold(d);
    return true;
  }
  pass(d);
  d.trouble = null;
  // Another language is on its way, perhaps for this very passage.
  if (d.here && !isSettled(d.setup, d.here)) hold(d);
  else onward(d);
  return true;
}

/** The file in `queue[at]` was heard to its end. */
function pass(d: Draft): void {
  const over = d.queue[d.at];
  if (over) {
    const { language, from, to } = over;
    const runs = d.heard[language] ?? [];
    const last = runs.at(-1);
    d.heard = {
      ...d.heard,
      [language]:
        last && last.from <= from && from <= last.to + 1
          ? [...runs.slice(0, -1), { from: last.from, to: Math.max(to, last.to) }]
          : [...runs, { from, to }],
    };
  }
  d.at += 1;
  d.offset_ms = 0;
}

/** Goes to the file in `queue[at]`, or past the passage if all of it was heard. */
function onward(d: Draft): void {
  const next = d.queue[d.at];
  if (next) return start(d, pauseBetween(d.queue[d.at - 1], next, d.setup));
  const { run, part, repeat, leavesSurah } = whatFollows(d);
  d.repeat = repeat;
  const stops = fallAsleep(d, leavesSurah);
  const pause_ms = stops ? 0 : d.setup.pause_passage_ms;
  if (run) {
    // What repeats is heard again. What follows begins after this passage; a range may begin
    // again inside of it, if joined Ayahs had made it larger.
    if (d.passage && run.from <= d.passage.to) d.heard = {};
    begin(d, run, pause_ms);
    askSkipped(d);
  } else if (part !== null) enterPart(d, part, startOf(pause_ms));
  else finish(d);
  if (stops) write(d);
}

/** Past a Surah of which nothing can be heard. */
function leavePart(d: Draft): void {
  const part = partAfter(d);
  const stops = fallAsleep(d, true);
  if (part === null) finish(d);
  else enterPart(d, part, startOf());
  if (stops) write(d);
}

/** `PB-30`, `CMP-17`: only ever asked between two passages. */
function fallAsleep(d: Draft, leavesSurah: boolean): boolean {
  const { sleep } = d;
  if (sleep === null) return false;
  if (sleep === "surah" ? !leavesSurah : d.io.now < sleep.until_ms) return false;
  // It broke into an Ayah whose passage had to start again: that Ayah is heard to its end.
  if (sleep !== "surah" && d.passage && d.passage.to < d.awake_to) return false;
  d.sleep = null;
  d.playing = false;
  d.io.out.push({ type: "pause" });
  return true;
}

function finish(d: Draft): void {
  stop(d);
  d.doing = { kind: "finished" };
  if (d.playing) d.io.out.push({ type: "pause" });
  d.playing = false;
  d.sleep = null;
  d.trouble = null;
  write(d);
}

/** The part after this one, or the first again if everything repeats. */
function partAfter(d: Draft): number | null {
  if (d.part + 1 < d.parts.length) return d.part + 1;
  return d.repeat.mode === "all" ? 0 : null;
}

/** What comes when this passage is over, by the repeat that is chosen (`PB-8` to `PB-10`). */
function whatFollows(d: Draft): {
  run: Run | null;
  part: number | null;
  repeat: Repeat;
  leavesSurah: boolean;
} {
  const { passage, plan } = d;
  let { repeat } = d;
  if (!passage || !plan) return { run: null, part: null, repeat, leavesSurah: true };
  const inside = (run: Run): ReturnType<typeof whatFollows> => ({
    run,
    part: null,
    repeat,
    leavesSurah: false,
  });

  // The Bismillah is read once: what repeats is the first Ayah after it.
  const range = repeat.mode === "range" ? rangeIn(d, repeat) : null;
  const isOver =
    (repeat.mode === "passage" && passage.from > 0) || (range && passage.to >= range.last.to);
  if (isOver) {
    if (repeat.left === null || repeat.left > 1) {
      repeat = { ...repeat, left: repeat.left === null ? null : repeat.left - 1 };
      return inside(range ? range.first : wholeRun(d, passage));
    }
    repeat = { mode: "off", left: null };
  }
  const next = plan.passages.find(({ from }) => from > passage.to);
  if (next) return inside(next);
  const part = partAfter(d);
  const after = part === null ? undefined : d.parts[part];
  const goesOn = after?.surah === d.here?.surah && (after?.from ?? 0) > passage.to;
  return { run: null, part, repeat, leavesSurah: !goesOn };
}

function write(d: Draft): void {
  const written = positionOf(d, d.io.now);
  if (!written) return;
  d.written_ms = d.io.now;
  d.io.out.push({ type: "write", position: written });
}

// ---------------------------------------------------------------- what fails

function trouble(d: Draft, kind: Trouble["kind"], stuck: boolean): Trouble {
  const unanswered =
    d.here && slotsOf(d.setup, d.here).find(({ slot }) => slot?.state === "unanswered");
  const about = kind === "nothing_to_play" || unanswered ? undefined : d.queue[d.at];
  return {
    kind,
    stuck,
    surah: d.here?.surah ?? 0,
    language: about?.language ?? unanswered?.language ?? null,
    from: about?.from ?? null,
    to: about?.to ?? null,
  };
}

function failed(d: Draft, n: number): boolean {
  if (d.doing.kind === "silence") return ended(d, n);
  const current = d.queue[d.at];
  if (d.doing.kind !== "sound" || d.doing.n !== n || !current || !d.here) return false;
  if (d.offset_ms >= d.effort.from_ms + CAME_FURTHER_MS)
    d.effort = { ...EFFORT, from_ms: d.offset_ms };
  d.trouble = trouble(d, "file", false);
  const wait = FILE_WAITS_MS[d.effort.file];
  if (wait !== undefined) {
    d.effort = { ...d.effort, file: d.effort.file + 1 };
    silence(d, wait, "sound");
  } else if (!d.effort.asked_again) {
    // The page cannot know why a file does not load. The API does.
    d.effort = { ...d.effort, asked_again: true };
    stop(d);
    const { n: asked } = askFor(d, d.here.surah, current.language, current.reciter);
    d.doing = { kind: "asking_again", n: asked };
  } else getStuck(d, "file");
  return true;
}

function getStuck(d: Draft, kind: Trouble["kind"]): void {
  stop(d);
  d.doing = { kind: "stuck" };
  d.trouble = trouble(d, kind, true);
}

function waitForNetwork(d: Draft, then: "sound" | "answers"): void {
  const wait = NETWORK_WAITS_MS[d.effort.network];
  if (wait === undefined) return getStuck(d, "network");
  d.effort = { ...d.effort, network: d.effort.network + 1, asked_again: false };
  d.trouble = trouble(d, "network", false);
  silence(d, wait, then);
}

/** The Surah was asked for again because of the file in `queue[at]` (contracts 5). */
function answeredAgain(d: Draft, answer: SurahAnswer | NoAnswer): void {
  const current = d.queue[d.at];
  if (!current || !d.here) return;
  if (answer === "network") return waitForNetwork(d, "sound");

  const key = keyFor(current.language, current.reciter);
  const old = d.here.slots[key];
  let slot = read(d.here.surah, key, answer);
  if (slot.state === "ready" && old?.state === "ready") {
    if (!isSameText(old.answer, slot.answer)) slot = { state: "missing", why: "other_version" };
    else if (slot.voice.files[current.from]?.url === current.track.url) return getStuck(d, "file");
  }
  setSlot(d, key, slot);
  const track = slot.state === "ready" && slot.voice.files[current.from];
  // The language is out for the rest of the Surah, and the others go on (`PB-32`).
  if (!track) return settle(d);

  const { files } = (slot as Extract<Slot, { state: "ready" }>).voice;
  d.plan = planOf(voicesOf(d.setup, d.here), d.parts[d.part] as Part, d.setup);
  d.queue = d.queue.map((sound) =>
    sound.language === current.language
      ? { ...sound, track: files[sound.from] ?? sound.track }
      : sound,
  );
  // Another recording of the same words begins at its start.
  if (track.duration_ms !== current.track.duration_ms) d.offset_ms = 0;
  d.effort = { ...d.effort, file: 0 };
  load(d);
}

/** Only files of one text ever sound in one Surah (`CMP-3`). */
const isSameText = (a: SurahAnswer, b: SurahAnswer): boolean =>
  a.text_version?.id === b.text_version?.id &&
  a.tracks.length === b.tracks.length &&
  a.tracks.every((track, at) => track.ayah_from === b.tracks[at]?.ayah_from);
