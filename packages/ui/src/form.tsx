import type { JSX } from "@solidjs/web";
import {
  DEV,
  Show,
  createEffect,
  createMemo,
  createSignal,
  createUniqueId,
  flush,
  omit,
  onCleanup,
  onSettled,
  untrack,
} from "solid-js";

import {
  FormContext,
  isNewRecord,
  keepLines,
  isSending,
  keyOf,
  slowly,
  useForm,
  type FieldInfo,
  type FormCodes,
  type FormContextValue,
  type FormRecord,
  type FormSave,
  type Now,
  type Outcome,
} from "./form/base/context";
import { CONTROL, Clash, Hint, Label, MEDIUM, Problem, clashWords } from "./form/base/parts";
import {
  isTypedSince,
  keepTouched,
  nameOf,
  takeSnapshot,
  type Snapshot,
} from "./form/base/unsaved";
import { warnBeforeUnload } from "./form/unsaved";
import { Button, type ButtonVariant } from "./foundation/Button";
import { useAskLeave } from "./overlay/AskLeave";
import type { AtRisk } from "./overlay/at-risk";
import { CLOSING } from "./overlay/opener";
import { useUi } from "./provider";

export { FormActions } from "./form/base/FormActions";
export { FormErrors } from "./form/base/FormErrors";
export { PasswordInput } from "./form/base/PasswordInput";
export { SaveBar } from "./form/base/SaveBar";
export { useRow } from "./form/base/row";
export { Select, TextArea, type Option } from "./form/base/Select";
export { Checkbox, CheckboxGroup, RadioGroup, Segmented, Switch } from "./form/base/choices";
export {
  newRecord,
  tellNow,
  useForm,
  type FormCodes,
  type FormRecord,
  type FormSave,
  type NewRecord,
} from "./form/base/context";
export { BARE, BOX, CONTROL } from "./form/base/parts";
export { dropUnsaved } from "./form/unsaved";

type Problems = Record<string, string | undefined>;

/** What an ApiError says about a field: "source.url" belongs to "source". */
function fromApi(error: unknown, name: string): string | undefined {
  const { fields } = (error ?? {}) as { fields?: readonly { field: string; message: string }[] };
  if (!Array.isArray(fields)) return undefined;
  const list = fields as { field: string; message: string }[];
  const found =
    list.find((f) => f.field === name) ??
    list.find((f) => f.field.startsWith(`${name}.`) || f.field.startsWith(`${name}[`));
  return found?.message;
}

/**
 * The only form in the apps; oxlint rejects a bare one.
 *
 * A browser that rebuilds a page for the Back button, or reopens a closed tab,
 * types back what was in its fields, whoever is signed in by then. One
 * person's unsaved text would stand in the next one's form. autocomplete="off" is
 * what stops that; Cache-Control does not.
 *
 * Fields are read from the form on submit, not mirrored in signals: a page can
 * be typed into before it is hydrated.
 *
 * A form changes no field that nobody touched, and what somebody typed or chose
 * stays when the record is read again (keepTouched).
 *
 * Someone who leaves with something typed and not saved is asked first, and so is
 * someone who leaves while a save is running; onSuccess can go to another page.
 */
export function Form<R extends FormRecord>(props: FormProps<R>): JSX.Element {
  if (DEV) createEffect(() => props.save, claim);
  // Another record is another form: nothing typed, said or sent for the last one
  // may reach it. That it was not known yet which one it is, is no other record.
  const turn = createMemo<{ count: number; record: string | undefined }>((last) => {
    const record = keyOf(props.record);
    const isSame = !last || last.record === undefined || last.record === record;
    return { count: last ? last.count + (isSame ? 0 : 1) : 1, record };
  });
  return (
    <Show when={turn().count} keyed>
      <RecordForm {...props} />
    </Show>
  );
}

/** The saves that have a form. */
const claimed = new WeakSet<FormSave>();

/** Two forms with one save would show each other's error, and drop each other's change. */
function claim(save: FormSave): (() => void) | undefined {
  // Only what useApiMutation made; others hold nothing.
  if (!save.begin) return undefined;
  if (claimed.has(save)) {
    throw new Error("Two forms use the same useApiMutation. Each form needs its own.");
  }
  claimed.add(save);
  return () => void claimed.delete(save);
}

export interface FormProps<R extends FormRecord = FormRecord> {
  /**
   * What it edits: the record itself, as it was loaded, `person.data`. While that
   * is undefined nothing can be sent. For something new it is
   * `newRecord("reciter", translator.data?.id)`. If the API gives a record no id,
   * add one in queryFn.
   *
   * When it is another one, by its id, the form starts afresh. So it does when it
   * is undefined again: whether a row has left its list or is still being loaded
   * cannot be told here. `useRow` keeps the row of a dialog.
   *
   * The defaults of all fields come from it.
   */
  record: R | undefined;
  /** The result of useApiMutation, one for each form. */
  save: FormSave;
  /**
   * Sends it. Answer true when what was sent is the record now, as mutate()
   * does: the form then counts as saved, and one for something new is emptied for
   * the next.
   *
   * `record` is what the form was opened for. Send it there, and not to where the
   * page is by the time something is answered.
   */
  onSubmit: (fields: FormData, record: R, form: HTMLFormElement) => boolean | Promise<boolean>;
  /**
   * Finds mistakes before anything is sent: messages by the name of the field.
   * An empty required field, and what an input itself cannot read, are found
   * without it; what is said here of an empty one is said instead of "Fill this in".
   */
  check?: (fields: FormData) => Problems;
  /** This screen's words for the API's codes, and the field each belongs under. */
  codes?: FormCodes;
  /** Only for signing in, where the browser is meant to fill in the fields. */
  autocomplete?: "on";
  class?: string;
  children: JSX.Element;
}

function RecordForm<R extends FormRecord>(props: FormProps<R>): JSX.Element {
  const ui = useUi();
  const id = createUniqueId();
  const [askLeave, Question] = useAskLeave();
  let form: HTMLFormElement | undefined;
  let keeper: ReturnType<typeof keepTouched> | undefined;
  let isGone = false;
  onCleanup(() => {
    isGone = true;
  });
  /** Found here, before sending. null: nothing was, and the API's answer counts. */
  const [found, setFound] = createSignal<Problems | null>(null);
  const [isUnsaved, setUnsaved] = createSignal(false);
  const [version, setVersion] = createSignal(0);
  /** Changes when a field comes or goes. */
  const [known, setKnown] = createSignal(0);
  const [outcome, setOutcome] = createSignal<Outcome>();
  /** Fields changed since they were found wrong: what was said no longer holds. */
  const [corrected, setCorrected] = createSignal<ReadonlySet<string>>(new Set());
  /** Typed, left, and cannot be right: told before anything is sent. */
  const [left, setLeft] = createSignal<ReadonlyMap<string, string>>(new Map());
  /** The record is one object that changes, or a new one each time; this only tells which. */
  const key = createMemo(() => keyOf(props.record));
  const [summaries, setSummaries] = createSignal(0, { ownedWrite: true });
  const [bars, setBars] = createSignal(0, { ownedWrite: true });
  /** Sending waits until the record was read again. */
  const [isWaiting, setWaiting] = createSignal(false);
  /** Fields changed here and in the record, with what it has now. */
  const [clashes, setClashes] = createSignal<ReadonlyMap<string, string>>(new Map());
  /** For a screen reader, when the focus does not move to what is wrong. */
  const [said, setSaid] = createSignal("");
  const fields = new Map<string, FieldInfo>();
  const nows = new Map<string, Now>();
  /** The clashes that were read out: who types on past the same value is not told again. */
  const told = new Map<string, string>();
  const readers = new Set<(fields: FormData) => void>();
  /** What a control is still getting for a value that was chosen already. */
  const coming = new Set<Promise<unknown>>();
  // Not a signal: the guard has to know at once.
  let sending = 0;
  /** How often the form was emptied. */
  let resets = 0;
  /** Something new was saved, and nothing was typed since. */
  let isDone = false;
  /** What stood in the form when it was last emptied. */
  let emptied: Snapshot | undefined;
  /** What stood in the form when it was last sent, and where the focus was. */
  let sent: { fields: Snapshot; focus: Element | null } | undefined;

  const coded = createMemo((): { field?: string; text: string } | undefined => {
    const { code } = (props.save.error ?? {}) as { code?: unknown };
    if (typeof code !== "string" || !props.codes || !Object.hasOwn(props.codes, code)) return;
    const words = props.codes[code];
    return typeof words === "string" ? { text: words } : words;
  });
  const problem = (name: string): string | undefined =>
    (corrected().has(name) ? undefined : wasWrong(name)) ?? left().get(name);
  const wasWrong = (name: string): string | undefined => {
    const own = found();
    if (own) return own[name];
    const code = coded();
    return code?.field === name ? code.text : fromApi(props.save.error, name);
  };

  /** What the API found wrong with something that is no field of this form. */
  const strays = createMemo((): { field: string; message: string }[] => {
    known();
    const { fields: said } = (props.save.error ?? {}) as { fields?: unknown };
    if (!Array.isArray(said)) return [];
    return (said as { field: string; message: string }[]).filter(
      ({ field }) =>
        ![...fields.keys()].some(
          (n) => field === n || field.startsWith(`${n}.`) || field.startsWith(`${n}[`),
        ),
    );
  });
  if (DEV) {
    // What is wrong with all of it, "body", belongs to no field. The screen has words for it.
    // So has what the API says about a rule without a field, such as how many days are left.
    const unnamed = () =>
      strays().filter(({ field }) => (field !== "body" && field !== "") || coded() === undefined);
    createEffect(unnamed, (all) => {
      if (all.length === 0) return;
      // Not of a form that is going, whose fields go before it.
      const timer = setTimeout(() =>
        reportError(
          new Error(
            `The API refused ${all.map((f) => `"${f.field}" (${f.message})`).join(", ")}, and no field ` +
              `of the form has that name. It has ${[...fields.keys()].map((n) => `"${n}"`).join(", ")}. ` +
              "Give a field the name the API has for it, or the person cannot be told where the mistake is.",
          ),
        ),
      );
      return () => clearTimeout(timer);
    });
  }

  const others = createMemo(() => {
    known();
    const own = found();
    const error = props.save.error;
    const wrong = [...fields.values()].filter((f) => wasWrong(f.name));
    const messages: string[] = [];
    if (own) {
      for (const [name, message] of Object.entries(own)) {
        if (message && !fields.has(name)) messages.push(message);
      }
    } else if (error) {
      // The API's own words for a field that this form does not have are for whoever
      // builds it, and name things nobody sees here. A field that the screen has
      // words for says it already.
      const isSaid = coded()?.field !== undefined && wrong.length > 0;
      if (wrong.length === 0 || (strays().length > 0 && !isSaid)) {
        messages.push(coded()?.text ?? ui.errorText(error));
      }
    }
    return { fields: wrong, messages };
  });

  const boxes = (): HTMLElement[] => [
    ...(form?.querySelectorAll<HTMLElement>("[data-field]") ?? []),
  ];
  const focusIn = (box: HTMLElement | undefined): void => {
    // Of a group of buttons the chosen one: that is where Tab goes, too.
    const control =
      box?.querySelector<HTMLElement>("input[type=radio]:checked") ??
      box?.querySelector<HTMLElement>("input:not([type=hidden]), select, textarea, button");
    if (!control) return;
    control.focus();
    // WebKit gives a tick box the focus and leaves it out of sight, or under a bar that sticks.
    control.scrollIntoView?.({ block: "nearest" });
  };
  const focus = (name: string): void => focusIn(boxes().find((b) => b.dataset.field === name));
  let saying: ReturnType<typeof setTimeout> | undefined;
  const hush = (): void => {
    clearTimeout(saying);
    setSaid("");
  };
  const say = (text: string): void => {
    // The same words again are only read out when they come anew.
    hush();
    saying = setTimeout(() => {
      if (!isGone) setSaid(text);
    }, 50);
  };
  /** Goes to the first field that is wrong; `stay` only says what it is. */
  const showFirst = (stay = false): void => {
    if (isGone) return;
    const box = boxes().find((b) => untrack(() => wasWrong(b.dataset.field ?? "")));
    const name = box?.dataset.field ?? "";
    const before = document.activeElement;
    if (!stay) focusIn(box);
    // Going to a field reads it out with what is wrong. Being there already does not.
    if (box && document.activeElement === before) {
      say(`${fields.get(name)?.label ?? ""}: ${untrack(() => wasWrong(name)) ?? ""}`);
    }
  };

  const now = (name: string): { value: string; isText: boolean } | undefined => {
    if (fields.get(name)?.isSecret) return undefined;
    const known = nows.get(name);
    const value = known?.words();
    return value === undefined ? undefined : { value, isText: known?.isText === true };
  };
  const sayClashes = (names: string[]): void => {
    if (names.length === 0) return;
    const words = (name: string): string => untrack(() => clashWords(ui.text, now(name)));
    say(names.map((name) => `${fields.get(name)?.label ?? ""}: ${words(name)}`).join(" "));
  };
  const look = (isQuiet = false): void => {
    if (!keeper || isGone) return;
    const clashing = keeper.clashes();
    const before = untrack(clashes);
    const fresh = [...clashing.keys()].filter((name) => before.get(name) !== clashing.get(name));
    if (fresh.length > 0 || clashing.size < before.size) setClashes(clashing);
    const untold = fresh.filter((name) => told.get(name) !== clashing.get(name));
    for (const name of untold) told.set(name, clashing.get(name) ?? "");
    if (!isQuiet) sayClashes(untold);
    // The last one ended by itself: the record has what was typed.
    if (before.size > 0 && clashing.size === 0) hush();
    const has = keeper.hasChanges();
    setUnsaved(has);
    if (has) setOutcome(undefined);
    setVersion((n) => n + 1);
  };
  const touched = (e: Event): void => {
    isDone = false;
    keeper?.touch(e.target);
    const name = e.target instanceof Element ? nameOf(e.target as HTMLInputElement) : "";
    const field = name || (e.target as Element).closest<HTMLElement>("[data-field]")?.dataset.field;
    if (field && untrack(() => wasWrong(field))) setCorrected((all) => new Set(all).add(field));
    if (field) tellLeft(field, undefined);
    look();
    // What is wrong with one field can depend on another, such as the first and the last day.
    // The fields judge themselves in an effect.
    if (untrack(left).size > 0) setTimeout(tellLeftAgain);
  };
  const tellLeft = (name: string, text: string | undefined): void => {
    if (untrack(left).get(name) === text) return;
    setLeft((all) => {
      const next = new Map(all);
      if (text) next.set(name, text);
      else next.delete(name);
      return next;
    });
  };
  /** A date, a number or an address that cannot be right. What is empty is told when the form is sent. */
  const mistake = (c: HTMLInputElement): string | undefined => {
    if (!c.willValidate || c.value === "") return undefined;
    if (c.validity.customError) return c.validationMessage;
    return c.validity.typeMismatch && c.type === "email" ? ui.text.invalidEmail : undefined;
  };
  const tellLeftAgain = (): void => {
    if (isGone || !form) return;
    const inputs = [...form.elements].filter((c) => c instanceof HTMLInputElement);
    for (const name of untrack(left).keys()) {
      tellLeft(
        name,
        inputs
          .filter((c) => nameOf(c) === name)
          .map(mistake)
          .find(Boolean),
      );
    }
  };
  const leave = (e: FocusEvent): void => {
    const from = e.target as Element;
    const box = from.closest("[data-field]");
    // To its own button, such as the calendar, or into what that button opened: still in the field.
    if (e.relatedTarget instanceof Node && box?.contains(e.relatedTarget)) return;
    if (from.getAttribute("aria-expanded") === "true") return;
    const c =
      from instanceof HTMLInputElement
        ? from
        : box?.querySelector<HTMLInputElement>("input:not([type=hidden])");
    const name = c && nameOf(c);
    if (!c || !name || !mistake(c)) return;
    const round = resets;
    const judge = (): void => {
      if (isGone || round !== resets || !c.isConnected || document.activeElement === c) return;
      const text = mistake(c);
      if (!text || untrack(() => problem(name))) return;
      tellLeft(name, text);
      say(`${fields.get(name)?.label ?? ""}: ${text}`);
    };
    // The line moves what is below it. A button that is being pressed must not
    // slip away from under the mouse, or the press would be lost.
    if (!document.querySelector(":active")) return judge();
    const wait = new AbortController();
    const then = (): void => {
      wait.abort();
      setTimeout(judge);
    };
    const timer = setTimeout(then, 1000);
    wait.signal.addEventListener("abort", () => clearTimeout(timer));
    document.addEventListener("click", then, { capture: true, signal: wait.signal });
  };

  const isAnyOn = (el: HTMLFormElement, name: string): boolean => {
    const own = [...el.elements].filter((c) => nameOf(c as HTMLInputElement) === name);
    return own.length === 0 || own.some((c) => !c.matches(":disabled"));
  };

  const missing = (c: HTMLInputElement | HTMLSelectElement): string =>
    c.type === "checkbox"
      ? ui.text.requiredTick
      : c.type === "radio" || c.type.startsWith("select")
        ? ui.text.requiredChoice
        : ui.text.required;

  /** What the browser and the parts themselves know to be wrong. */
  const invalid = (el: HTMLFormElement, data: FormData, own: Problems = {}): Problems => {
    const wrong: Problems = {};
    const { text } = ui;
    for (const control of el.elements) {
      const c = control as HTMLInputElement;
      const name = nameOf(c);
      if (!name || !c.willValidate || c.validity.valid || wrong[name]) continue;
      wrong[name] = c.validity.customError
        ? c.validationMessage
        : c.validity.valueMissing
          ? (own[name] ?? missing(c))
          : c.validity.typeMismatch && c.type === "email"
            ? text.invalidEmail
            : text.invalid;
    }
    // A hidden input, which a picker fills in, is not validated by the browser, and neither is a
    // group of boxes to tick. The form may have better words for it than "Fill this in".
    for (const field of fields.values()) {
      if (field.required && !data.get(field.name) && isAnyOn(el, field.name)) {
        wrong[field.name] ??= own[field.name] ?? text.required;
      }
    }
    return wrong;
  };

  const isEmptied = (el: HTMLFormElement): boolean => {
    const now = [...takeSnapshot(el)];
    return now.length === emptied?.size && now.every(([c, state]) => emptied?.get(c) === state);
  };

  /** In development: the record has changed in this moment, and its fields with it. */
  let isLoading = false;
  if (DEV) {
    createEffect(
      () => JSON.stringify(props.record),
      () => {
        isLoading = true;
        setTimeout(() => (isLoading = false));
      },
    );
  }
  /** Looks at what the page changed. */
  const follow = (): void => {
    const late = keeper?.follow() ?? [];
    if (!DEV || isLoading || late.length === 0) return;
    reportError(
      new Error(
        `The default of ${late.map((name) => `"${name}"`).join(", ")} came after the record. Sent ` +
          "before that, the field would have been saved empty. All fields of a form come from its " +
          "record: read together what belongs together, in one queryFn, or leave `record` " +
          "undefined until all of it is there.",
      ),
    );
  };

  const submit = async (el: HTMLFormElement): Promise<void> => {
    if (untrack(isWaiting)) return;
    while (coming.size > 0) {
      setWaiting(true);
      await Promise.all(coming);
      if (isGone) return;
      setWaiting(false);
    }
    // What was typed a moment ago counts: the parts judge it in their effects.
    flush();
    // Also a record that was loaded a moment ago.
    if (observer?.takeRecords().length) follow();
    let record = untrack(() => props.record);
    if (record === undefined || untrack(() => props.save.isHeld || isWaiting())) return;
    // Enter once more, in a form that was just emptied: that is not another one.
    // A part may have filled in something since, without a word.
    if (isDone && isEmptied(el)) return;
    const waits = (): Promise<unknown> | undefined =>
      untrack(() => {
        // What nobody touched would be sent as it was before, or empty.
        if (props.save.outOfDate) return props.save.upToDate?.();
        return isNewRecord(record!) || !keeper?.hasBlank() ? undefined : props.save.firstReads?.();
      });
    // Again after each wait: of two forms that waited for one record, one goes first.
    for (let wait = waits(); wait; wait = waits()) {
      const known = untrack(clashes);
      setWaiting(true);
      const isRead = await wait;
      if (isGone) return;
      setWaiting(false);
      flush();
      if (isRead === false) return;
      follow();
      look(true);
      flush();
      const unseen = [...untrack(clashes)].flatMap(([name, value]) =>
        known.get(name) === value ? [] : [name],
      );
      if (unseen[0] !== undefined) {
        // Nobody has seen yet that it would put away what somebody else entered.
        const at = document.activeElement;
        focus(unseen[0]);
        // Going to a field reads it out with what stands under it.
        sayClashes(document.activeElement === at ? unseen : unseen.slice(1));
        return;
      }
      record = untrack(() => props.record);
      if (record === undefined) return;
    }
    const data = new FormData(el);
    // A browser leaves out what is disabled, and the record would lose it.
    for (const control of el.elements) {
      const c = control as HTMLInputElement;
      if (!c.name || !c.matches(":disabled") || c.tagName === "BUTTON") continue;
      const isOff = (c.type === "checkbox" || c.type === "radio") && !c.checked;
      if (isOff || c.type === "file") continue;
      if (control instanceof HTMLSelectElement && control.multiple) {
        for (const option of control.selectedOptions) data.append(c.name, option.value);
      } else data.append(c.name, c.value);
    }
    for (const read of readers) read(data);
    const own = untrack(() => props.check?.(data));
    const wrong = { ...own, ...invalid(el, data, own) };
    // Blanks are no reason, and no API takes them for one. A form can have better words for it.
    for (const c of el.querySelectorAll("textarea")) {
      const name = nameOf(c);
      if (name && c.willValidate && c.required && c.value.trim() === "")
        wrong[name] ??= ui.text.required;
    }
    setCorrected(new Set<string>());
    setLeft(new Map<string, string>());
    if (Object.values(wrong).some(Boolean)) {
      setFound(wrong);
      queueMicrotask(showFirst);
      return;
    }
    setFound(null);
    const now = { fields: takeSnapshot(el), focus: document.activeElement };
    sent = now;
    sending++;
    const before = resets;
    props.save.holds?.(record);
    try {
      if ((await untrack(() => props.onSubmit(data, record, el))) !== true || isGone) return;
      void (untrack(() => props.save.settled?.()) ?? Promise.resolve()).then(() => {
        if (!isGone && !keeper?.hasChanges()) setOutcome("saved");
      });
      if (isNewRecord(record)) {
        isDone = true;
        // The page has emptied it already, or somebody types the next one.
        if (resets === before) {
          if ([...now.fields.keys()].some((c) => isTypedSince(now.fields, c))) isDone = false;
          else el.reset();
        }
        emptied = takeSnapshot(el);
        return;
      }
      if (resets !== before) return;
      told.clear();
      hush();
      const readAgain = keeper?.saved(now.fields);
      void untrack(() => props.save.refreshed?.())?.then((isRead) => {
        if (!isRead || isGone) return;
        // First what the page itself makes of the answer.
        flush();
        readAgain?.();
        look();
      });
    } finally {
      sending--;
      look();
    }
  };

  const isGuarded = (): boolean => props.autocomplete !== "on";
  /**
   * Once a save is answered isPending is false, and onSuccess may go elsewhere
   * although the form does not know yet that it is saved.
   */
  const atRisk = (): AtRisk | undefined => {
    if (!isGuarded()) return undefined;
    if (sending > 0 && !props.save.waitsFor) return props.save.isPending ? "saving" : undefined;
    // Its box asked before it closed, or what was typed is saved. A question would go with it.
    return isUnsaved() && !form?.closest(CLOSING) ? "typed" : undefined;
  };

  // Before the next: an error of the last record is none of this one. Not when the
  // same record is read again: its error has not been dealt with.
  createEffect(key, (name) =>
    untrack(() => {
      const { record, save } = props;
      save.begin?.(name, record);
      // Something new about a record, such as the reason for a refusal.
      return record && isNewRecord(record) ? save.asks?.() : undefined;
    }),
  );

  // oxlint-disable-next-line solid/reactivity -- slowly tracks it
  const isSlow = slowly(() => isWaiting() || props.save.waitsFor !== undefined);
  const waitsFor = (): string | undefined => {
    if (!isSlow()) return undefined;
    if (coming.size > 0) return ui.text.stillSaving;
    const why = props.save.waitsFor ?? props.save.outOfDate;
    return why === "saving" ? ui.text.stillSaving : ui.text.readingAgain;
  };
  /** What to say of a record that may be old. An open form says nothing while it is read. */
  const old = (): string | undefined => {
    const why = props.save.outOfDate;
    if (why === "failed") return ui.text.notReadAgain;
    if (props.save.isHeld) return why === "reading" ? ui.text.readingAgain : ui.text.stillSaving;
    // The bar says it itself.
    return bars() > 0 ? undefined : waitsFor();
  };
  let line: HTMLDivElement | undefined;
  createEffect(
    () => ({ isHeld: props.save.isHeld === true, isQuiet: old() === undefined }),
    ({ isHeld, isQuiet }) => {
      const at = document.activeElement;
      // A dialog has put the focus in the first field, where it can no longer be.
      if (isHeld && form?.contains(at)) line?.focus({ preventScroll: true });
      const isInDialog = at?.matches("[role=dialog]") && form && at.contains(form);
      if (isHeld || !isQuiet || !at || (at !== line && !isInDialog)) return;
      // Back to where it was when the form was sent, if it was.
      const last = sent?.focus;
      if (last instanceof HTMLElement && last.isConnected && form?.contains(last)) last.focus();
      else focusIn(boxes()[0]);
    },
  );

  // The API's answer: go to the first field it did not accept.
  createEffect(
    () => props.save.error,
    (error) => {
      if (!error) return;
      setCorrected(new Set<string>());
      const at = document.activeElement;
      // Somebody who went on typing is not taken away from it.
      const hasMoved =
        sent !== undefined &&
        at !== document.body &&
        (at !== sent.focus || isTypedSince(sent.fields, at));
      queueMicrotask(() => showFirst(hasMoved));
    },
  );
  createEffect(
    () => isGuarded() && (isUnsaved() || props.save.isPending),
    (warn) => {
      if (!warn) return;
      window.addEventListener("beforeunload", warnBeforeUnload);
      return () => window.removeEventListener("beforeunload", warnBeforeUnload);
    },
  );
  ui.guardLeave?.(
    () => untrack(atRisk) !== undefined,
    (go) => {
      const what = untrack(atRisk) ?? "typed";
      askLeave(what, () => {
        // The page may stay the same one, with another record.
        if (untrack(atRisk) === "typed") form?.reset();
        go();
      });
    },
  );
  let observer: MutationObserver | undefined;
  onSettled(() => {
    if (!form) return;
    keeper = keepTouched(form);
    // It may have been typed into before the page was live.
    keeper.follow();
    look();
    // A default that changes is a record that was loaded.
    observer = new MutationObserver(() => {
      follow();
      look();
    });
    observer.observe(form, {
      subtree: true,
      childList: true,
      characterData: true,
      attributes: true,
      attributeFilter: ["value", "checked", "selected", "data-saved"],
    });
    return () => observer?.disconnect();
  });

  const value: FormContextValue = {
    id,
    get save() {
      return props.save;
    },
    get isBusy() {
      return props.save.isPending || isWaiting();
    },
    get waitsFor() {
      return waitsFor();
    },
    get isBlocked() {
      return props.save.isBlocked || key() === undefined || props.save.isHeld === true;
    },
    get autocomplete() {
      return props.autocomplete ?? "off";
    },
    problem,
    isClashing: (name) => clashes().has(name),
    clashCount: () => clashes().size,
    tellNow(name, words) {
      nows.set(name, words);
      return () => {
        if (nows.get(name) === words) nows.delete(name);
      };
    },
    now: (name) => {
      clashes();
      return now(name);
    },
    useNow(name) {
      hush();
      told.delete(name);
      untrack(() => keeper?.use(name, nows.get(name)?.use));
      look();
      // Before the button goes, and the focus with it.
      focus(name);
    },
    others,
    register(field) {
      fields.set(field.name, field);
      setKnown((n) => n + 1);
      return () => {
        if (fields.get(field.name) === field) {
          fields.delete(field.name);
          tellLeft(field.name, undefined);
        }
        setKnown((n) => n + 1);
      };
    },
    hasSummary: () => summaries() > 0,
    addSummary() {
      setSummaries((n) => n + 1);
      return () => void setSummaries((n) => n - 1);
    },
    addBar() {
      setBars((n) => n + 1);
      return () => void setBars((n) => n - 1);
    },
    waitFor(value) {
      // How it ended is for the control to say; the form only waits.
      const ended: Promise<unknown> = value.catch(() => undefined).then(() => coming.delete(ended));
      coming.add(ended);
    },
    onRead(read) {
      readers.add(read);
      return () => void readers.delete(read);
    },
    focus,
    isUnsaved,
    outcome,
    version,
    discard() {
      setFound(null);
      untrack(() => props.save.reset?.());
      form?.reset();
      setOutcome("discarded");
    },
  };

  return (
    <>
      {/* post, so that a submit the page does not catch never puts a field in the URL. */}
      {/* oxlint-disable-next-line qp/no-bare-form -- this is the one */}
      <form
        ref={form}
        id={id}
        class={[props.class, { "opacity-60": props.save.isHeld }]}
        // To be seen, not to be changed: what it shows may be from before the save.
        inert={props.save.isHeld}
        method="post"
        // Its own messages, in the reader's language and under the field.
        novalidate
        autocomplete={value.autocomplete}
        data-unsaved={isGuarded() && isUnsaved() ? "" : undefined}
        data-saving={isGuarded() && isSending(props.save) ? "" : undefined}
        onSubmit={(e) => {
          e.preventDefault();
          void submit(e.currentTarget);
        }}
        onInput={touched}
        onChange={touched}
        onFocusOut={(e) => {
          // On leaving, a field writes what was typed in its own way: "4.0" is then "4".
          keeper?.touch(e.target);
          look();
          leave(e);
        }}
        onReset={() => {
          resets++;
          keeper?.forget();
          told.clear();
          setLeft(new Map<string, string>());
          hush();
          // The event comes before the values change.
          setTimeout(() => {
            keeper?.restore();
            look();
            // The parts show their value again in an effect.
            flush();
            if (form) emptied = takeSnapshot(form);
          });
        }}
      >
        <FormContext value={value}>{props.children}</FormContext>
      </form>
      <Show when={summaries() + bars() === 0 && clashes().size > 1}>
        <p class="mt-3 text-small text-attn">{ui.text.fieldsChanged(clashes().size)}</p>
      </Show>
      <Show when={summaries() + bars() === 0 && others().messages.length > 0}>
        <p role="alert" class="mt-3 text-small font-medium text-danger">
          {others().messages.join(" ")}
        </p>
      </Show>
      {/* There from the start: a screen reader watches only what it knows. Outside
          the form, where nothing is read out while it is held. */}
      <div
        ref={line}
        tabindex="-1"
        class={
          old()
            ? "above-tab-bar sticky z-20 -mx-4 mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-line bg-surface px-4 py-3 text-small text-ink-2 outline-none md:mx-0"
            : "sr-only"
        }
      >
        <p role="status">{old() ?? said()}</p>
        <Show when={props.save.outOfDate === "failed"}>
          <Button
            size="small"
            onClick={() => {
              // The button goes, and the focus with it.
              line?.focus({ preventScroll: true });
              void props.save.upToDate?.();
            }}
          >
            {ui.text.tryAgain}
          </Button>
        </Show>
      </div>
      <Question />
    </>
  );
}

/** What a control needs to belong to its Field: spread it on a select or a textarea. */
export interface FieldControl {
  id: string;
  name: string;
  class: JSX.ClassValue;
  required: boolean | undefined;
  autocomplete: string | undefined;
  "aria-invalid": "true" | undefined;
  "aria-describedby": string | undefined;
}

/** Not value or checked: setting those again takes away what the person typed. */
type InputProps = Omit<
  JSX.InputHTMLAttributes<HTMLInputElement>,
  keyof FieldControl | "children" | "value" | "checked"
>;

/**
 * A labelled control, with what the API said about it below. `name` is the
 * property of the request body it fills. It is an <input>, and takes everything
 * one does, unless children makes another control. What it starts with is its
 * defaultValue: when that changes, because the record was loaded or loaded
 * again, it shows in a field nobody has typed in and leaves the others alone.
 *
 * Say `required` for what must be filled in: it gets a mark.
 */
export function Field(
  props: InputProps & {
    name: string;
    label: string;
    hint?: string;
    required?: boolean;
    autocomplete?: string;
    /**
     * Its value is masked or sealed, such as an account number: when it has changed
     * meanwhile, only that is said, and not to what.
     */
    secret?: boolean;
    /** Its answer is a code or a number of a few letters. A phone number and a date know it themselves. */
    short?: boolean;
    /** For the box around label, control and messages. */
    class?: string;
    controlClass?: string;
    children?: (control: FieldControl) => JSX.Element;
  },
): JSX.Element {
  const form = useForm();
  const id = createUniqueId();
  const problem = (): string | undefined => form.problem(props.name);

  createEffect(
    () => ({
      name: props.name,
      label: props.label,
      required: props.required ?? false,
      isSecret: props.secret,
    }),
    (field) => form.register(field),
  );

  const control: FieldControl = {
    id,
    get name() {
      return props.name;
    },
    get class() {
      return [CONTROL, { [MEDIUM]: props.short || props.type === "tel" }, props.controlClass];
    },
    get required() {
      return props.required;
    },
    // Said on the control too: for some browsers the form's word is not enough.
    get autocomplete() {
      return props.autocomplete ?? (form.autocomplete === "off" ? "off" : undefined);
    },
    get "aria-invalid"() {
      return problem() ? ("true" as const) : undefined;
    },
    get "aria-describedby"() {
      const ids = [
        problem() && `${id}-problem`,
        form.isClashing(props.name) && `${id}-clash`,
        props.hint && `${id}-hint`,
      ].filter(Boolean);
      return ids.join(" ") || undefined;
    },
  };
  const input = omit(
    props,
    "name",
    "label",
    "hint",
    "required",
    "autocomplete",
    "secret",
    "short",
    "class",
    "controlClass",
    "children",
  );

  return (
    <div data-field={props.name} class={["min-w-0", props.class]}>
      <Label for={id} required={props.required && !props.disabled}>
        {props.label}
      </Label>
      <Show when={props.children} keyed fallback={<PlainInput {...input} {...control} />}>
        {(make) => make(control)}
      </Show>
      <Show when={problem()}>{(text) => <Problem id={`${id}-problem`}>{text()}</Problem>}</Show>
      <Clash id={`${id}-clash`} name={props.name} label={props.label} />
      <Show when={props.hint}>{(hint) => <Hint id={`${id}-hint`}>{hint()}</Hint>}</Show>
    </div>
  );
}

function PlainInput(props: JSX.InputHTMLAttributes<HTMLInputElement>): JSX.Element {
  let input: HTMLInputElement | undefined;
  keepLines(props as { name?: string; defaultValue?: unknown }, () => input);
  return <input type="text" {...props} ref={[(el) => (input = el), props.ref]} />;
}

/**
 * Disabled while saving is not possible, which includes the time before the page
 * is hydrated: a submit would reload it. During a save it is only marked so, or
 * it would drop the focus; the save itself refuses to run twice.
 */
export function SubmitButton(props: {
  variant?: ButtonVariant;
  class?: string;
  children: JSX.Element;
}): JSX.Element {
  const form = useForm();
  return (
    <Button
      type="submit"
      // It may stand in the foot of a dialog.
      form={form.id}
      variant={props.variant ?? "primary"}
      class={props.class}
      disabled={form.isBlocked}
      busy={form.isBusy}
    >
      {props.children}
    </Button>
  );
}
