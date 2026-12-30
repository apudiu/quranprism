import type { JSX } from "@solidjs/web";
import { createMemo, createSignal, untrack } from "solid-js";

import { useForm } from "../../base/context";
import type { ComboboxProps, Picking } from "../../inputs/Combobox";
import { useInputs } from "../../inputs/settings";
import type { Choice } from "../choice";
import { matching, plain, tidy } from "../matching";
import { SearchBox } from "./SearchBox";

/** The list of a Combobox: what was found for the text, and what is said about it. */
export function FoundBox(props: { box: ComboboxProps; pick: Picking }): JSX.Element {
  const form = useForm();
  const inputs = useInputs();
  const pick = untrack(() => props.pick);
  const [isAdding, setAdding] = createSignal(false);

  const isAnswered = createMemo(
    () =>
      !props.box.onSearch ||
      (props.box.choicesFor !== undefined && tidy(props.box.choicesFor) === pick.wanted()),
  );
  const isWaiting = (): boolean => !isAnswered() && !props.box.hasFailed;
  /**
   * While the page asks for the next text, what the last one found stays to be seen:
   * the list would fold up and open again with each letter. None of it can be chosen.
   */
  const shown = createMemo((before: Choice[] | undefined): Choice[] => {
    if (props.box.hasFailed) return [];
    if (!isAnswered()) return before ?? [];
    return props.box.onSearch ? props.box.choices : matching(props.box.choices, pick.wanted());
  });
  const chosen = createMemo((): Choice[] => [pick.chosen()].filter((one) => one !== null));
  const note = (): string | undefined => {
    if (props.box.hasFailed) return inputs.text.searchFailed;
    if (isAdding() || !isAnswered()) return inputs.text.searching;
    return shown().length === 0 ? (props.box.noMatches ?? inputs.text.noMatches) : undefined;
  };
  const addLabel = (): string | undefined => {
    const text = pick.wanted();
    if (!props.box.onAdd || !text || !isAnswered() || props.box.hasFailed) return undefined;
    return props.box.choices.some((c) => plain(c.label) === plain(text))
      ? undefined
      : props.box.addLabel?.(text);
  };
  const add = async (): Promise<void> => {
    const text = untrack(pick.wanted);
    if (!props.box.onAdd || untrack(isAdding)) return;
    setAdding(true);
    try {
      const made = await props.box.onAdd(text);
      // Something else was typed in the meantime.
      if (made && untrack(pick.wanted) === text) pick.take(made);
    } finally {
      setAdding(false);
    }
  };

  return (
    <SearchBox
      id={props.box.id as string | undefined}
      name={props.box.name as string | undefined}
      saved={props.box.defaultChoice?.label ?? ""}
      label={props.box.label}
      ariaLabel={props.box["aria-label"] as string | undefined}
      describedBy={props.box["aria-describedby"] as string | undefined}
      isInvalid={props.box["aria-invalid"] === "true"}
      isRequired={props.box.required === true}
      disabled={props.box.disabled === true}
      placeholder={props.box.placeholder as string | undefined}
      shown={shown()}
      chosen={chosen()}
      isOpen={pick.isOpen()}
      onOpenChange={(isNow, isByTyping) => {
        if (!isNow) pick.close();
        else if (!isByTyping) pick.openAll();
      }}
      find={pick.query()}
      onText={pick.typed}
      onClearText={pick.forget}
      onClear={props.box.required ? undefined : pick.takeAway}
      onChoose={([choice]) => {
        if (choice) pick.take(choice);
      }}
      note={isWaiting() && shown().length > 0 ? undefined : note()}
      isWaiting={isWaiting()}
      // Not where the text may mean a new one, or somebody the page has yet to look for.
      marksFirst={!props.box.onSearch && !props.box.onAdd}
      addLabel={addLabel()}
      onAdd={() => form.waitFor(add())}
      onBlur={pick.left}
      hasFocus={document.activeElement === pick.input()}
      ref={pick.bind}
    />
  );
}
