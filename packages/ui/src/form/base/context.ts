import {
  createContext,
  createEffect,
  createSignal,
  untrack,
  useContext,
  type Accessor,
} from "solid-js";

const WORDS: unique symbol = Symbol("new record");

/** Something that is not there yet. Only newRecord makes one. */
export interface NewRecord {
  readonly [WORDS]: string;
}

/** What a form edits: the record as it was loaded, or something new. */
export type FormRecord = { readonly id: string } | NewRecord;

/**
 * For a form that makes something. On a page about something else, name that
 * too: `newRecord("reciter", translator.data?.id)` starts afresh for each translator,
 * and is undefined until it is known which one it is. So with what the page
 * chose outside of the form, such as the kind of leave: the form does not see
 * that, and after a save takes the next one for the same again.
 */
export function newRecord(what: string): NewRecord;
export function newRecord(what: string, ...about: string[]): NewRecord;
export function newRecord(what: string, ...about: (string | undefined)[]): NewRecord | undefined;
export function newRecord(what: string, ...about: (string | undefined)[]): NewRecord | undefined {
  return about.includes(undefined) ? undefined : { [WORDS]: ["new", what, ...about].join(" ") };
}

export const isNewRecord = (record: FormRecord): record is NewRecord => WORDS in record;

/** What tells two records apart; undefined while there is none. */
export const keyOf = (record: FormRecord | undefined): string | undefined =>
  record && (isNewRecord(record) ? record[WORDS] : record.id);

/** What a form shows of its save. The result of useApiMutation is one. */
export interface FormSave {
  /** From the press to the answer. */
  readonly isPending: boolean;
  /**
   * For what it waits, when it was pressed and nothing was sent yet. Until then it can
   * be called back: closing the box that asks does it.
   */
  readonly waitsFor?: "saving" | "reading";
  /** The record that a box asks about was there, and is not any more. */
  readonly isGone?: boolean;
  readonly isBlocked: boolean;
  /** An ApiError among these puts its field messages under the fields. */
  readonly error?: unknown;
  /** Forgets the last error. */
  reset?(): void;
  /**
   * Something is opened to be edited, by its id: the last error is forgotten. If
   * it is another record than before, so is a save under way, and the key that
   * lets a save be repeated: neither may reach the new one.
   */
  begin?(name: string | undefined, record?: object): void;
  /** What is about to be sent belongs to this record, as it was last read. */
  holds?(record: object): void;
  /**
   * A box is open that asks about a record, the given one or that of the save. When
   * it changes meanwhile that is an error, and what is agreed to next is not sent.
   * Call the answer when the box closes.
   */
  asks?(record?: () => object | undefined): () => void;
  /** What the page still reads for the first time, which may be a part of the record. */
  firstReads?(): Promise<void> | undefined;
  /** The record was old when the form was opened, and is still: seen, not changed. */
  readonly isHeld?: boolean;
  /**
   * Why what is shown of the record may be old: another save that changes it is
   * running, it is being read again, or that failed.
   */
  readonly outOfDate?: "saving" | "reading" | "failed";
  /** Waits until it is not, and asks again if that failed. Whether it worked. */
  upToDate?(): Promise<boolean>;
  /**
   * Whether the record was read again after the last save. False when that did not
   * work, or when what was read does not hold it; what was saved then counts.
   */
  refreshed?(): Promise<boolean>;
  /** After the last save: when all was read again that "Saved" has to wait for. */
  settled?(): Promise<void>;
}

/** Sent, and not answered: nobody can call it back, and its answer has to be seen. */
export const isSending = (save: FormSave | undefined): boolean =>
  save !== undefined && save.isPending && save.waitsFor === undefined;

/** True after a moment: mostly it is over by then, and a line that flickers helps nobody. */
export function slowly(is: () => boolean): Accessor<boolean> {
  const [isSlow, setSlow] = createSignal(false);
  createEffect(is, (now) => {
    if (!now) return void setSlow(false);
    const timer = setTimeout(() => setSlow(true), 400);
    return () => clearTimeout(timer);
  });
  return () => is() && isSlow();
}

/** A field's own words for an API code, and the field they belong under. */
export type FormCodes = Record<string, string | { field: string; text: string }>;

export interface FieldInfo {
  name: string;
  label: string;
  required: boolean;
  /** An account number, for one: what it is now is not written under it. */
  isSecret?: boolean;
}

/** What the record has for a field by now, for who changed it too. */
export interface Now {
  /** As the field shows it, "" for nothing; undefined when that is not known. */
  words: () => string | undefined;
  /** Free text, which needs marks around it inside a sentence. */
  isText?: boolean;
  /** Puts it into a control that keeps its value elsewhere than in the page. */
  use?: () => void;
}

/** What became of what was typed last. */
export type Outcome = "saved" | "discarded" | undefined;

export interface FormContextValue {
  /** The form element's: a button outside of it, such as in the foot of a dialog, names it. */
  readonly id: string;
  readonly save: FormSave;
  /** Being saved, or waiting to be: the record is read again first. */
  readonly isBusy: boolean;
  /** Why it has not been sent yet, although it was asked to. */
  readonly waitsFor: string | undefined;
  /** Whether it can be sent: not while saving is not possible, or the record is not there yet. */
  readonly isBlocked: boolean;
  readonly autocomplete: "on" | "off";
  /** What is wrong with a field: found here before sending, or by the API after. */
  problem: (name: string) => string | undefined;
  /** Whether somebody else changed a field that the person has changed, too. */
  isClashing: (name: string) => boolean;
  clashCount: Accessor<number>;
  /** Says how to word what the record has; without it only that it has changed. */
  tellNow: (name: string, now: Now) => () => void;
  /** What the record has for a field, in the words of its control. */
  now: (name: string) => { value: string; isText: boolean } | undefined;
  /** Takes that instead of what was typed, and goes to the field. */
  useNow: (name: string) => void;
  /** What is wrong and stands under no field. */
  others: Accessor<{ fields: FieldInfo[]; messages: string[] }>;
  register: (field: FieldInfo) => () => void;
  /** Whether a FormErrors says it; without one the SaveBar does, or else the form. */
  hasSummary: Accessor<boolean>;
  addSummary: () => () => void;
  addBar: () => () => void;
  /**
   * For a control whose value is on its way, such as a new translator that is being
   * added: a form that is sent waits for it, instead of asking for a choice that the
   * person has made.
   */
  waitFor: (value: Promise<unknown>) => void;
  /**
   * For an input that shows a value in another way than the API takes it, such as
   * a date: it puts the value in place of the text when the form is sent. A field
   * nobody touched puts back exactly what the record holds.
   */
  onRead: (read: (fields: FormData) => void) => () => void;
  focus: (name: string) => void;
  /** Whether something was typed that is not saved. */
  isUnsaved: Accessor<boolean>;
  outcome: Accessor<Outcome>;
  /** Changes when a control may hold something else, for whoever shows its value again. */
  version: Accessor<number>;
  discard: () => void;
}

export const FormContext = createContext<FormContextValue | null>(null);

export function useForm(): FormContextValue {
  const form = useContext(FormContext);
  if (!form) throw new Error("Fields, SubmitButton, FormErrors and SaveBar belong inside <Form>");
  return form;
}

/** For a control: what stands under its field when the record has changed as well. */
export function tellNow(props: { readonly name?: unknown }, now: Now): void {
  const form = useForm();
  createEffect(
    () => props.name,
    (name) => (typeof name === "string" && name ? form.tellNow(name, now) : undefined),
  );
}

/**
 * A browser changes the line breaks of a text it shows. What nobody touched goes
 * back to the API as it came. For free text.
 */
export function keepLines(
  props: { readonly name?: string; readonly defaultValue?: unknown },
  control: () => HTMLInputElement | HTMLTextAreaElement | undefined,
): void {
  const form = useForm();
  const start = (): string => (props.defaultValue == null ? "" : String(props.defaultValue));
  tellNow(props, { words: start, isText: true });
  /** What the browser makes of a text in this control. */
  const asShown = (el: HTMLInputElement | HTMLTextAreaElement, text: string): string => {
    const other = el.cloneNode() as typeof el;
    other.value = text;
    return other.value;
  };
  createEffect(
    () => props.name,
    (name) =>
      form.onRead((fields) => {
        const start = untrack(() => props.defaultValue);
        const el = control();
        if (!name || typeof start !== "string" || !el || !fields.has(name)) return;
        if (el.value === asShown(el, start)) fields.set(name, start);
      }),
  );
}
