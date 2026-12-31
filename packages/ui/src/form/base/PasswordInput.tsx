import type { JSX } from "@solidjs/web";
import { createSignal, omit } from "solid-js";

import { useText } from "../../provider";
import { BARE, BOX } from "./parts";

/** A password that can be looked at, inside a Field. */
export function PasswordInput(
  props: Omit<JSX.InputHTMLAttributes<HTMLInputElement>, "value" | "type" | "children"> & {
    /** Which one the browser's password manager is to fill in or make. */
    autocomplete: "current-password" | "new-password" | (string & {}) | undefined;
  },
): JSX.Element {
  const text = useText();
  const [isShown, setShown] = createSignal(false);
  const rest = omit(props, "class");
  return (
    <div class={BOX}>
      <input
        autocapitalize="none"
        spellcheck="false"
        // Dots and Latin letters keep their order in a Persian page, and stand where its text begins.
        dir="ltr"
        {...rest}
        type={isShown() ? "text" : "password"}
        class={[BARE, "from-page-edge"]}
      />
      <button
        type="button"
        aria-controls={props.id}
        class="shrink-0 rounded-control px-3 text-small font-medium text-brand focus-visible:outline-offset-[-4px]"
        onClick={() => setShown((s) => !s)}
      >
        {isShown() ? text.hide : text.show}
      </button>
    </div>
  );
}
