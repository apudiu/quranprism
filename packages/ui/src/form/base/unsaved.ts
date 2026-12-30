/**
 * Whether a form holds something that was typed and not saved, judged by the
 * controls themselves: what stands in one against its default, which is the
 * record as it was loaded. So a record that loads later, or again, needs nobody
 * to say so.
 */

type Control = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;

function isControl(el: Element): el is Control {
  return (
    el instanceof HTMLInputElement ||
    el instanceof HTMLTextAreaElement ||
    el instanceof HTMLSelectElement
  );
}

/**
 * The field a control belongs to. What is typed into a picker is not sent, so it
 * has no name of its own: data-name says whose it is.
 */
export const nameOf = (el: Control): string => el.name || (el.dataset.name ?? "");

const isTickable = (el: Control): el is HTMLInputElement =>
  el instanceof HTMLInputElement && (el.type === "checkbox" || el.type === "radio");

const NEVER_TYPED = new Set(["file", "hidden", "submit", "button", "reset", "image"]);

/** What stands in a control, as one text. */
function stateOf(el: Control): string {
  if (el instanceof HTMLSelectElement && el.multiple) {
    return JSON.stringify([...el.selectedOptions].map((o) => o.value));
  }
  if (isTickable(el)) return String(el.checked);
  return el.value;
}

/**
 * What it started with: the record as the page wrote it. undefined for a control
 * that has no such thing.
 *
 * A hidden input has no default of its own. A part that writes one, such as a
 * picker, puts what was saved in data-saved and sends an input event when it
 * changes the value.
 */
function defaultOf(el: Control): string | undefined {
  if (el.dataset.saved !== undefined) return el.dataset.saved;
  if (el instanceof HTMLSelectElement) {
    const options = [...el.options];
    const chosen = options.filter((o) => o.defaultSelected).map((o) => o.value);
    if (el.multiple) return JSON.stringify(chosen);
    // Without a default the browser itself chooses the first.
    return chosen.at(-1) ?? options.find((o) => !o.disabled)?.value ?? "";
  }
  if (isTickable(el)) return String(el.defaultChecked);
  if (el instanceof HTMLInputElement && NEVER_TYPED.has(el.type)) return undefined;
  return lines(el, el.defaultValue);
}

/** The default the page gave, also of a list, where the browser would choose one itself. */
function given(el: Control): string {
  if (el instanceof HTMLSelectElement) {
    return [...el.options]
      .filter((o) => o.defaultSelected)
      .map((o) => o.value)
      .join();
  }
  const start = defaultOf(el);
  return isTickable(el) && start === "false" ? "" : (start ?? "");
}

/** A text area gives back its lines with \n, whatever the record had. */
const lines = (el: Control, text: string): string =>
  el instanceof HTMLTextAreaElement ? text.replace(/\r\n?/g, "\n") : text;

function put(el: Control, state: string): void {
  if (stateOf(el) === state) return;
  if (isTickable(el)) el.checked = state === "true";
  else if (el instanceof HTMLSelectElement && el.multiple) {
    const values = JSON.parse(state) as string[];
    for (const option of el.options) option.selected = values.includes(option.value);
  } else el.value = state;
}

const controls = (form: HTMLFormElement): Control[] =>
  [...form.elements].filter(isControl).filter((el) => nameOf(el) !== "");

export type Snapshot = Map<Control, string>;

export const takeSnapshot = (form: HTMLFormElement): Snapshot =>
  new Map(controls(form).map((el) => [el, stateOf(el)]));

/** Whether it holds something else than when the snapshot was taken. */
export const isTypedSince = (snapshot: Snapshot, el: Element | null): boolean =>
  el !== null &&
  snapshot.has(el as Control) &&
  stateOf(el as Control) !== snapshot.get(el as Control);

/** The other radio buttons of a group change with the one that is chosen. */
const together = (el: Control): Control[] =>
  isTickable(el) && el.type === "radio" && el.form
    ? controls(el.form).filter((c) => isTickable(c) && c.type === "radio" && c.name === el.name)
    : [el];

/**
 * Keeps two promises when a record loads, or loads again, under a form: what the
 * person typed or chose stays until it is saved or discarded, and what nobody
 * touched shows the record. The browser keeps only typed text: a list or a group
 * of radio buttons goes with its new default, whatever was chosen in it.
 */
export function keepTouched(form: HTMLFormElement) {
  /** What was typed or chosen and is not saved. */
  let touched = new WeakMap<Control, string>();
  /** What the page wrote as the default, when it was last looked at. */
  const written = new WeakMap<Control, string>();
  /** Those without a default. */
  const bare = new WeakSet<Control>();
  /**
   * What was saved, until the page says what became of it. Not written into the
   * page's own defaults: it would not notice, and never correct them.
   */
  const accepted = new WeakMap<Control, string>();
  /** Changed by the last save: it is the API that may have made something else of it. */
  const own = new WeakSet<Control>();

  /** Changed here, and by somebody else in the record. */
  let clashing = new WeakSet<Control>();

  const startOf = (el: Control): string | undefined => accepted.get(el) ?? defaultOf(el);
  const isChanged = (el: Control): boolean =>
    el instanceof HTMLInputElement && el.type === "file"
      ? (el.files?.length ?? 0) > 0
      : stateOf(el) !== (startOf(el) ?? stateOf(el));

  const touch = (el: Control): void => {
    const group = together(el);
    const changed = group.some(isChanged);
    for (const c of group) {
      if (changed) touched.set(c, stateOf(c));
      else touched.delete(c);
    }
  };

  /**
   * Looks at what the page changed: defaults, options, whole controls. `moved`
   * holds what a control started with before that. Answers with the fields that
   * had no default and have one now, while nobody had touched the form: a default
   * that follows from a choice is none that was late.
   */
  const follow = (moved = new Map<Control, string | undefined>()): string[] => {
    const all = controls(form);
    const isTouched = all.some((el) => touched.has(el));
    const late = all.filter((el) => !isTouched && bare.has(el) && given(el) !== "").map(nameOf);
    for (const el of all) {
      // Another button of a group is another choice, and no late one.
      if (together(el).every((c) => given(c) === "")) bare.add(el);
      else bare.delete(el);
    }
    for (const el of all) {
      if (!written.has(el) || written.get(el) === defaultOf(el)) continue;
      for (const c of together(el)) {
        if (!moved.has(c)) moved.set(c, accepted.get(c) ?? written.get(c));
      }
    }
    // The record was read again: that counts, and no longer what was sent.
    for (const el of moved.keys()) accepted.delete(el);
    for (const el of moved.keys()) {
      const group = together(el);
      if (group.some((c) => own.has(c))) continue;
      const mine = (c: Control): string => touched.get(c) ?? stateOf(c);
      const isClash =
        group.some((c) => moved.get(c) !== defaultOf(c)) &&
        group.some((c) => mine(c) !== moved.get(c)) &&
        group.some((c) => mine(c) !== defaultOf(c));
      if (isClash) clashing.add(el);
      else clashing.delete(el);
    }
    for (const el of moved.keys()) own.delete(el);
    for (const el of all) {
      const now = defaultOf(el);
      if (now === undefined) continue;
      const isNew = !written.has(el);
      written.set(el, now);
      // A picker looks after itself.
      if (el.dataset.saved !== undefined) continue;
      const kept = touched.get(el);
      if (isNew) {
        // Typed or chosen before the page was live.
        if (isChanged(el)) touch(el);
      } else if (kept !== undefined) {
        // The browser keeps typed text by itself.
        if (el instanceof HTMLSelectElement || isTickable(el)) put(el, kept);
      } else if (moved.has(el) && stateOf(el) !== now) {
        if (stateOf(el) === moved.get(el)) put(el, now);
        // Changed without a word, by a part or an extension.
        else touch(el);
      }
    }
    // What the record has by now is no longer the person's own: a save whose answer
    // was lost had worked, or somebody else entered the same. It follows from here on.
    for (const el of moved.keys()) if (!together(el).some(isChanged)) touched.delete(el);
    return [...new Set(late)];
  };

  return {
    follow: (): string[] => follow(),
    /** Whether a field stands empty that nobody touched: its default may still come. */
    hasBlank: (): boolean =>
      controls(form).some(
        (el) => el.name !== "" && bare.has(el) && !together(el).some((c) => touched.has(c)),
      ),
    hasChanges: (): boolean => controls(form).some(isChanged),
    /** The fields that the person and somebody else have changed, with what the record has now. */
    clashes(): Map<string, string> {
      const found = new Map<string, string>();
      for (const el of controls(form)) {
        const name = nameOf(el);
        if (found.has(name) || !clashing.has(el) || !together(el).some(isChanged)) continue;
        found.set(name, together(el).map(defaultOf).join());
      }
      return found;
    },
    /** The field takes what the record has. `own` does it for a control that keeps its value itself. */
    use(name: string, own?: () => void): void {
      const field = controls(form).filter((el) => nameOf(el) === name);
      for (const el of field) {
        touched.delete(el);
        clashing.delete(el);
      }
      if (own) {
        own();
        return;
      }
      for (const el of field) put(el, defaultOf(el) ?? stateOf(el));
      // As if it had been typed or chosen: the parts and the page listen for that.
      const at = field.find((el) => !isTickable(el) || el.checked);
      for (const type of ["input", "change"]) at?.dispatchEvent(new Event(type, { bubbles: true }));
    },
    /** Somebody changed a control. */
    touch(target: EventTarget | null): void {
      if (target instanceof Element && isControl(target)) touch(target);
    },
    /**
     * What was sent is the record now; what was typed while it was on its way is
     * not. Answers with what to do once the record was read again: if the page has
     * not changed a default by then, the API did not take it as it was sent, such
     * as "e-1" for "E-1", and the record counts.
     */
    saved(sent: Snapshot): () => void {
      for (const [el, state] of sent) {
        clashing.delete(el);
        if (defaultOf(el) === undefined) continue;
        if (state === startOf(el)) own.delete(el);
        else own.add(el);
        if (stateOf(el) === state) touched.delete(el);
        if (el.dataset.saved !== undefined) el.dataset.saved = state;
        else accepted.set(el, state);
      }
      return () => {
        const moved = new Map<Control, string>();
        for (const [el, state] of sent) if (accepted.get(el) === state) moved.set(el, state);
        follow(moved);
      };
    },
    /** The form goes back to what is saved. */
    forget(): void {
      touched = new WeakMap();
      clashing = new WeakSet();
    },
    /** After the browser did that: it knows the page's defaults, not what was saved since. */
    restore(): void {
      for (const el of controls(form)) {
        const start = accepted.get(el);
        if (start !== undefined) put(el, start);
      }
    },
  };
}
