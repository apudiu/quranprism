import { showWait } from "@qp/ui/overlay";
import { useQueryClient, type Query } from "@tanstack/solid-query";
import { createEffect, createSignal, flush, onCleanup, untrack } from "solid-js";

import { mayDo, useMe } from "~/lib/account";
import { ChangedError, NotSentError, UnclearSaveError, isUnclear } from "~/lib/errors";
import { t } from "~/lib/i18n";
import { NoAnswerError, noticeRefusal } from "~/lib/query";
import {
  isBeingSaved,
  isLoaded,
  isReading,
  markAllOld,
  originOf,
  readingOf,
  sourcesOf,
  startSave,
  watch,
} from "~/lib/running-saves";
import { useSession } from "~/lib/session";

export interface ApiMutationOptions<V, T> {
  /** Sends the request. */
  mutationFn: (variables: V) => Promise<T>;
  /**
   * What a button changes that has no form, as a query answered it: `() =>
   * person.data`. It waits for a save of the same record that is on its way, and
   * a form that is open on it waits for this one. If the record is another one
   * after that, nothing is sent: nobody agrees to what they have not seen. So it is
   * after a change of the person's own. A form names its own.
   */
  record?: () => Saved | undefined;
  /**
   * What has to be read again before a form says "Saved", by query key. Mostly
   * nothing: after a save every answer counts as old, and what is on screen is
   * read again anyway. Read when the save starts, so it can use props and signals.
   */
  invalidates?: (variables: V) => readonly (readonly unknown[])[];
  /**
   * After a save that worked, unless the person has left the page, or its form
   * went on to another record: the place to navigate from, to close a dialog, or
   * to say so. What it throws is not a failed save.
   */
  onSuccess?: (data: T, variables: V) => void;
  /** What the caller needs for this. The API checks again. */
  permission?: string;
}

/** A record as the API gives it. */
export interface Saved {
  readonly id: string;
}

export interface ApiMutation<V> {
  /**
   * Saves, and says whether it worked; what went wrong is in `error`. Never
   * throws. Also false when it worked and the form has gone on to another record
   * by then, or the person has left: whatever is on screen now, such as another
   * row's dialog, has nothing to do with it. False without sending anything while
   * blocked, or while a save is running: the same one again is a double click and
   * changes nothing, another one is an error, so rows that save on their own each
   * need their own hook.
   */
  mutate(variables: V): Promise<boolean>;
  /** Whether a save is running, from the press to the answer. */
  readonly isPending: boolean;
  /**
   * For what it waits, as long as it was pressed and nothing was sent. A box that asks
   * says so, and closing it calls the save back; for a button a message says it.
   */
  readonly waitsFor: "saving" | "reading" | undefined;
  /** The record of the box that is open was there, and is not any more. */
  readonly isGone: boolean;
  /**
   * Whether saving is not possible now: no session, a
   * permission that is missing or not known yet, or isHeld.
   */
  readonly isBlocked: boolean;
  /** Whether the caller lacks the permission, for certain. Hide the button then. */
  readonly isForbidden: boolean;
  readonly error: Error | null;
  /** Forgets the last error. */
  reset(): void;
  /**
   * A form or a dialog starts on a record; Form and Confirm call it. Another one
   * than before has nothing to do with the last: neither its error, nor a save of
   * it that is still running.
   */
  begin(name: string | undefined, record?: object): void;
  /** The form is about to send what it holds, and has waited for the record itself. */
  holds(): void;
  /**
   * A box is open that asks about a record: about `record` of the options, or the
   * one that is given. When that changes meanwhile it is said, and the next
   * `mutate` sends nothing. Call the answer when the box closes.
   */
  asks(record?: () => object | undefined): () => void;
  /** What the page still reads for the first time; undefined when that is nothing. */
  firstReads(): Promise<void> | undefined;
  /**
   * The record was old when it was opened, and is still: it can be seen and not
   * changed. A form that was open before goes on taking text.
   */
  readonly isHeld: boolean;
  /**
   * Why what the page shows of the record may be old: another save that changes it
   * or may do so is running, it is being read again, or that failed.
   */
  readonly outOfDate: OutOfDate | undefined;
  /** Waits until the record is not old, and asks again if that failed. Whether it worked. */
  upToDate(): Promise<boolean>;
  /** After the last save: whether the record was read again. */
  refreshed(): Promise<boolean>;
  /** After the last save: when what `invalidates` names was read again. */
  settled(): Promise<void>;
}

export type OutOfDate = "saving" | "reading" | "failed";

/** After this long nobody knows any more what became of a save. */
const LONGEST_SAVE = 30_000;

/** Files take as long as they take. */
function hasFile(value: unknown): boolean {
  if (value instanceof Blob) return true;
  if (value instanceof FormData) return [...value.values()].some(hasFile);
  return typeof value === "object" && value !== null && Object.values(value).some(hasFile);
}

interface Asked {
  record: () => object | undefined;
  /** What the person agrees to; undefined until there is a record. */
  seen: string | undefined;
  /** Something was sent, and the record is read again after it: that is no news. */
  isAnswered: boolean;
}

const contentOf = (record: object | undefined): string | undefined =>
  record && JSON.stringify(record);

/** What makes two saves the same one. */
function fingerprint(variables: unknown): string | undefined {
  return JSON.stringify(variables, (_, value: unknown) =>
    value instanceof File ? [value.name, value.size, value.type, value.lastModified] : value,
  );
}

/**
 * The only way this app writes to the API; oxlint rejects the others.
 *
 * solid-query's useMutation runs a save as a Solid action, which holds back
 * every state change that touches it until the save is over: pressing Sign out
 * during a slow save did nothing on screen. It also keeps a save made offline
 * and sends it later, from whatever page the person is on by then. This one is
 * sent once, now, and fails where it can be seen. Repeating it is the person's
 * choice.
 */
export function useApiMutation<V, T>(options: ApiMutationOptions<V, T>): ApiMutation<V> {
  const cache = useQueryClient();
  const { state } = useSession();
  const account = options.permission ? useMe() : undefined;
  // ownedWrite: closing a box calls back what waits in it.
  const [isPending, setPending] = createSignal(false, { ownedWrite: true });
  const [waitsFor, setWaitsFor] = createSignal<"saving" | "reading" | undefined>(undefined, {
    ownedWrite: true,
  });
  const [error, setError] = createSignal<Error | null>(null);
  // Not signals: those only change once the current event is over, and two
  // submits can come before then.
  let running: { print: string | undefined } | null = null;
  /** What was begun last, also something new. */
  let begun: string | undefined;
  /** The record that is being edited; undefined while there is none, or it is new. */
  let current: string | undefined;
  /** Where that came from. */
  let origin: Query | undefined;
  /** The saves sent since it was opened. */
  let mine = new Set<object>();
  /** It was up to date once since it was opened. */
  let wasFresh = false;
  let marking: Promise<void> = Promise.resolve();
  let lastKeys: readonly (readonly unknown[])[] = [];
  let hasSaved = false;
  // ownedWrite: a query of the next page can begin while Solid works that page out,
  // and look() hears of it there. Forbidden, that began again without end.
  const [isHeld, setHeld] = createSignal(false, { ownedWrite: true });
  const [outOfDate, setOutOfDate] = createSignal<OutOfDate | undefined>(undefined, {
    ownedWrite: true,
  });
  /** The same, at once and not when the current event is over. */
  let why: OutOfDate | undefined;
  const waiting = new Set<() => void>();
  let left = false;
  /** What is saved comes from a form, which waits before it asks for that. */
  let isFromForm = false;
  /** The box in which a save waits. */
  let waitingIn: Asked | undefined;
  /** The question that is open, and the record as the person has seen it. */
  let asked: Asked | undefined;
  // Its record is read in the page's own time, whoever changes it.
  const [question, setQuestion] = createSignal<Asked | undefined>(undefined, { ownedWrite: true });

  const target = (): Saved | undefined => untrack(() => options.record?.());
  const look = (): void => {
    // Most of what happens to the cache is no news to a form that is up to date.
    const isQuiet = (): boolean =>
      !cache
        .getQueryCache()
        .getAll()
        .some((q) => q.state.isInvalidated && q.isActive());
    const isSaving = current !== undefined && isBeingSaved(cache, current, mine);
    /** By a button that does not say what it changes. */
    const mayBeSaving = current !== undefined && isBeingSaved(cache, undefined, mine);
    if (wasFresh && why === undefined && !isSaving && !mayBeSaving && isQuiet()) return;
    const sources = current === undefined ? [] : sourcesOf(cache, current, origin);
    const old = sources.filter((query) => query.state.isInvalidated);
    if (isSaving) why = "saving";
    else if (old.length === 0) why = undefined;
    else why = old.some((q) => !isReading(q) && q.state.error !== null) ? "failed" : "reading";
    if (sources.length > 0 && why === undefined) wasFresh = true;
    // Nothing to hold a form for: it may be about something else.
    if (why === undefined && wasFresh && mayBeSaving) why = "saving";
    setOutOfDate(why);
    // A button has no text that would be put away: it waits when it is pressed.
    setHeld(why !== undefined && !wasFresh && !options.record);
    for (const go of waiting) go();
  };
  /** Until it is not old, or could not be read again. */
  const read = async (): Promise<boolean> => {
    const record = current;
    const isOver = (): boolean =>
      left || record !== current || why === undefined || why === "failed";
    look();
    if (!isOver()) {
      await new Promise<void>((done) => {
        const go = (): void => {
          if (!isOver()) return;
          waiting.delete(go);
          done();
        };
        waiting.add(go);
      });
    }
    return !left && record === current && why === undefined;
  };
  onCleanup(() => {
    left = true;
    for (const go of waiting) go();
  });
  onCleanup(
    watch(cache, () => {
      if (current !== undefined) look();
    }),
  );

  const isPermitted = (): boolean =>
    !account || (account.data !== undefined && mayDo(account.data, options.permission));

  const isClosed = (): boolean =>
    (options.record !== undefined && options.record() === undefined) ||
    state() !== "signed-in" ||
    !isPermitted();
  const isBlocked = (): boolean => isClosed() || isHeld();

  /** Another save changes this record, or it is being read again after one. */
  const changing = (record: Saved, save: object): (() => "saving" | "reading" | undefined) => {
    const from = originOf(cache, record.id, record);
    return () => {
      if (isBeingSaved(cache, record.id, new Set([save]))) return "saving";
      const isOld = (q: Query): boolean => q.state.isInvalidated && isReading(q);
      return sourcesOf(cache, record.id, from).some(isOld) ? "reading" : undefined;
    };
  };
  const until = (check: () => boolean): Promise<void> =>
    new Promise((done) => {
      const go = (): void => {
        if (!check()) return;
        stop();
        waiting.delete(go);
        done();
      };
      const stop = watch(cache, go);
      waiting.add(go);
    });
  /** What was pressed is not to be sent, or is none of this any more. */
  const drop = (): void => {
    running = null;
    waitingIn = undefined;
    setPending(false);
    setWaitsFor(undefined);
  };
  createEffect(waitsFor, (why) => {
    // A box says it itself.
    if (!why || waitingIn) return;
    let close: (() => void) | undefined;
    // Mostly it is over by then.
    const timer = setTimeout(() => {
      close = showWait(t(why === "saving" ? "ui.stillSaving" : "ui.readingAgain"));
    }, 400);
    return () => {
      clearTimeout(timer);
      close?.();
    };
  });

  createEffect(
    () => {
      const open = question();
      return open && { open, now: contentOf(open.record()) };
    },
    (state) => {
      if (state?.now === undefined || state.open !== asked) return;
      const { open, now } = state;
      open.seen ??= now;
      if (now !== open.seen && !running && !open.isAnswered) setError(new ChangedError(false));
    },
  );
  /** What the record is once it was read again after a save is what the next press agrees to. */
  const answered = async (open: Asked, save: object, marked: Promise<void>): Promise<void> => {
    open.isAnswered = true;
    await marked;
    const record = untrack(() => open.record()) as Saved | undefined;
    const isChanging = record && changing(record, save);
    const isOver = (): boolean => left || asked !== open || !isChanging?.();
    if (!isOver()) await until(isOver);
    if (left || asked !== open) return;
    flush();
    open.seen = untrack(() => contentOf(open.record())) ?? open.seen;
    open.isAnswered = false;
  };

  return {
    async mutate(variables) {
      if (untrack(isBlocked)) return false;
      const print = fingerprint(variables);
      if (running) {
        if (running.print !== print) setError(new NotSentError());
        return false;
      }
      const save = { print };
      running = save;
      // The form may have gone on to another record, which is not to notice.
      const isCurrent = (): boolean => running === save;
      setPending(true);
      setError(null);

      let record = current;
      const about = asked?.record ?? options.record;
      const now = (): string | undefined => untrack(() => contentOf(about?.()));
      const seen = asked ? asked.seen : now();
      const stop = (why: Error | null): false => {
        running = null;
        setError(why);
        setPending(false);
        return false;
      };
      if (options.record) {
        const given = target();
        const aim = given?.id;
        const isChanging = given && changing(given, save);
        const isWaiting = (): boolean => {
          const why = isCurrent() && !left ? isChanging?.() : undefined;
          // A form that is left while it says that it saves could not call this back.
          if (isCurrent() && (asked || !isFromForm)) setWaitsFor(why);
          return why !== undefined;
        };
        waitingIn = asked;
        // Looked at again after each wait, and nothing between that and the start:
        // of two that waited, one goes first.
        while (isWaiting()) await until(() => !isWaiting());
        if (!isCurrent()) return false;
        waitingIn = undefined;
        // The page first: the new revision is in what it shows now.
        flush();
        if (!isCurrent()) return false;
        if (left || aim === undefined || target()?.id !== aim) return stop(null);
        record = aim;
      }
      if (now() !== seen) {
        // The next press is for what stands there now.
        if (asked) asked.seen = now();
        return stop(new ChangedError(true));
      }
      const open = asked;
      // An upload takes as long as it takes, and keeps nobody waiting.
      const over = hasFile(variables) ? undefined : startSave(cache, record, save);
      mine.add(save);
      const markOld = async (): Promise<void> => {
        await markAllOld(cache);
        over?.();
      };
      let keys: readonly (readonly unknown[])[] = [];
      let sending: Promise<T> | undefined;
      let timer: ReturnType<typeof setTimeout> | undefined;
      let data: T;
      try {
        keys = untrack(() => options.invalidates?.(variables) ?? []);
        sending = options.mutationFn(variables);
        const tooLong = new Promise<never>((_, fail) => {
          if (hasFile(variables)) return;
          timer = setTimeout(() => {
            fail(new NoAnswerError());
            // It may still come, and what was read by then is old again.
            sending?.then(
              () => markAllOld(cache),
              () => undefined,
            );
          }, LONGEST_SAVE);
        });
        data = await Promise.race([sending, tooLong]);
      } catch (err) {
        const unclear = isUnclear(err);
        if (unclear) {
          const marked = markOld();
          if (open) void answered(open, save, marked);
        } else over?.();
        noticeRefusal(cache, err);
        if (isCurrent()) {
          setError(unclear ? new UnclearSaveError(err) : (err as Error));
          running = null;
          setPending(false);
        }
        return false;
      } finally {
        clearTimeout(timer);
      }

      const marked = markOld();
      if (open) void answered(open, save, marked);
      const isWanted = isCurrent() && !left;
      if (isCurrent()) {
        marking = marked;
        lastKeys = keys;
        hasSaved = true;
        running = null;
        setPending(false);
        // For the question before leaving: what onSuccess does is no longer during the save.
        flush();
      }
      if (isWanted) {
        try {
          options.onSuccess?.(data, variables);
        } catch (err) {
          // Saved is saved: said to be a failure, it would be saved twice.
          reportError(err);
        }
      }
      return isWanted;
    },
    get isPending() {
      return isPending();
    },
    get waitsFor() {
      return waitsFor();
    },
    get isGone() {
      const open = question();
      const isMissing = open !== undefined && open.record() === undefined;
      return isMissing && open.seen !== undefined;
    },
    get isBlocked() {
      return isBlocked();
    },
    get isForbidden() {
      return account?.data !== undefined && !isPermitted();
    },
    get isHeld() {
      return isHeld();
    },
    get error() {
      return error();
    },
    reset: () => void setError(null),
    get outOfDate() {
      return outOfDate();
    },
    begin(name, given) {
      // newRecord() says so in its name; an id has no spaces.
      const isNew = name?.startsWith("new ");
      const record = isNew ? target()?.id : name;
      if (import.meta.env.DEV && !isNew && name !== undefined && given) {
        const loaded = isLoaded(cache, name, given);
        if (loaded !== "yes") {
          throw new Error(
            (loaded === "no"
              ? `No loaded answer holds a record with the id "${name}". `
              : `An answer holds a record with the id "${name}", and this is not it. `) +
              "Give Form the record as a query answered it, not an object made from the address " +
              "or a prop: that is there before the record is, and would save empty fields. If the " +
              "API calls the id otherwise, or more belongs to it, add that in queryFn.",
          );
        }
      }
      setError(null);
      if (name !== begun) {
        begun = name;
        drop();
        hasSaved = false;
      }
      current = record;
      const opened = isNew ? target() : given;
      origin = record && opened ? originOf(cache, record, opened) : undefined;
      isFromForm = false;
      mine = new Set(running ? [running] : []);
      wasFresh = false;
      look();
    },
    holds() {
      isFromForm = true;
    },
    asks(record = options.record) {
      if (!record) return () => undefined;
      const mine: Asked = { record, seen: untrack(() => contentOf(record())), isAnswered: false };
      asked = mine;
      setQuestion(mine);
      return () => {
        if (asked !== mine) return;
        asked = undefined;
        setQuestion(undefined);
        if (waitingIn !== mine) return;
        // Pressed in it and not sent: closing it takes that back.
        drop();
        for (const go of waiting) go();
      };
    },
    firstReads() {
      const isReadingFirst = (): boolean =>
        cache
          .getQueryCache()
          .getAll()
          .some((q) => q.isActive() && q.state.data === undefined && isReading(q));
      return isReadingFirst() ? until(() => left || !isReadingFirst()) : undefined;
    },
    async upToDate() {
      look();
      if (why !== undefined && current !== undefined) {
        const old = new Set(
          sourcesOf(cache, current, origin).filter((q) => q.state.isInvalidated && !isReading(q)),
        );
        void cache.refetchQueries({ predicate: (query) => old.has(query) });
        look();
      }
      return read();
    },
    async refreshed() {
      await marking;
      return (
        hasSaved && current !== undefined && sourcesOf(cache, current, origin).length > 0 && read()
      );
    },
    async settled() {
      await marking;
      await readingOf(cache, lastKeys);
    },
  };
}
