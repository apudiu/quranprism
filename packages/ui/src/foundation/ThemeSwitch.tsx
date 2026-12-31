import type { JSX } from "@solidjs/web";
import { Show } from "solid-js";

import { Monitor, Moon, Sun } from "../icons";
import { useUi } from "../provider";
import { nextTheme, type Theme } from "../theme";
import { IconButton, type Icon } from "./Button";
import { Glyph } from "./Glyph";

const ICONS: Record<Theme, Icon> = { system: Monitor, light: Sun, dark: Moon };

/**
 * One button for the theme of this browser: its icon says which one it is, and each
 * press goes on to the next. `row` is for a menu, where it has words like its neighbours.
 */
export function ThemeSwitch(props: { row?: boolean }): JSX.Element {
  const ui = useUi();
  const icon = (): Icon => ICONS[ui.theme()];
  const label = (): string => `${ui.text.theme}: ${ui.text.themes[ui.theme()]}`;
  const press = (): void => ui.chooseTheme(nextTheme(ui.theme()));
  return (
    // Without a script it could do nothing, and on paper neither.
    <Show
      when={props.row}
      fallback={
        <IconButton
          icon={icon()}
          label={label()}
          class="noscript:hidden print:hidden"
          onClick={press}
        />
      }
    >
      <button
        type="button"
        aria-label={label()}
        class="flex min-h-11 w-full items-center gap-3 rounded-control px-3 text-start text-ink-2 hover:bg-sunken hover:text-ink lg:min-h-9"
        onClick={press}
      >
        <Glyph icon={icon()} />
        <span class="grow">{ui.text.theme}</span>
        <span class="text-small text-ink-3">{ui.text.themes[ui.theme()]}</span>
      </button>
    </Show>
  );
}
