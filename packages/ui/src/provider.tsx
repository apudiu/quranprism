import { I18nProvider } from "@kobalte/core/i18n";
import type { JSX } from "@solidjs/web";
import {
  Show,
  createContext,
  createSignal,
  merge,
  onSettled,
  untrack,
  useContext,
  type Accessor,
} from "solid-js";

import type { UiText } from "./text";
import type { AppTheme, Theme } from "./theme";
import { watchVerseFont } from "./verse-font";

/** What the shared parts need to know of the app they are in. */
export interface UiSettings {
  text: UiText;
  /** Where this app keeps the choice of light or dark. */
  appTheme: AppTheme;
  /**
   * Why something failed, for a person. `codes` holds a screen's own words for
   * the API's codes.
   */
  errorText: (error: unknown, codes?: Record<string, string>) => string;
  /** Whether trying again can help. Without it, it always might. */
  canRetry?: (error: unknown) => boolean;
  /**
   * When the parts of menus, dialogs and messages are fetched, which no page needs at first: when the
   * browser has nothing better to do, or when somebody first uses the page, where each kB counts.
   */
  loadsParts?: "when idle" | "when used";
  /**
   * Whether the page may be loaded anew now, for a part that did not come. Not while something plays:
   * then the part alone is asked for once more. Without it, it always may.
   */
  mayReload?: () => boolean;
  /** For the names of months, and how numbers are written. */
  locale?: string;
  /** The time zone of times on the page. Until it is known, a time is not shown. */
  zone?: string;
  /**
   * Calls `ask` instead of leaving, when the person goes to another page of the
   * app while `isUnsaved` says so. `ask` gets what continues on the way.
   * The router's, which this package does not know.
   */
  guardLeave?: (isUnsaved: () => boolean, ask: (leave: () => void) => void) => void;
  /**
   * A dialog, a sheet, a question, a popup or a menu was opened, over whatever is
   * open already. What it answers is called when that closes.
   */
  onLayer?: () => () => void;
}

interface UiContextValue extends UiSettings {
  locale: string;
  /** The time zone of this browser; undefined on the server and until the page is live. */
  browserZone: Accessor<string | undefined>;
  theme: Accessor<Theme>;
  chooseTheme: (theme: Theme) => void;
  /** Somebody pressed something whose part did not load. Takes what asks for it again; false: it is there now. */
  partFailed: (again: (() => void) | false) => void;
}

const UiContext = createContext<UiContextValue>();

/**
 * Instead of a menu or a dialog that did not come. After a release the old files
 * are gone, and as a rule only loading the page again helps; the browser asks first if
 * something typed would be lost. It cannot be loaded late itself.
 */
function PartFailed(props: { onAgain: () => void; onClose: () => void }): JSX.Element {
  const { text, mayReload } = useUi();
  // As it is when the message comes: another button under the finger would be pressed by mistake.
  const reloads = untrack(() => mayReload?.() ?? true);
  const button = "min-h-11 rounded-control px-3 font-semibold hover:bg-sunken";
  return (
    <div
      role="alert"
      // In reach although a dialog is open.
      data-kb-top-layer=""
      class="pointer-events-auto fixed inset-x-4 top-4 z-60 mx-auto flex max-w-120 flex-wrap items-center gap-x-2 rounded-control border border-danger bg-raised py-1 pe-1 ps-4 text-ink shadow-popup"
    >
      <p class="grow py-1.5">{text.partFailed}</p>
      <button
        type="button"
        class={[button, "text-brand"]}
        onClick={() => {
          if (mayReload?.() ?? true) location.reload();
          else props.onAgain();
        }}
      >
        {reloads ? text.reload : text.tryAgain}
      </button>
      <button type="button" class={[button, "text-ink-2"]} onClick={() => props.onClose()}>
        {text.close}
      </button>
    </div>
  );
}

/** Goes around the whole app, once. */
export function UiProvider(props: UiSettings & { children: JSX.Element }): JSX.Element {
  const [browserZone, setBrowserZone] = createSignal<string>();
  onSettled(() => {
    watchVerseFont();
    setBrowserZone(new Intl.DateTimeFormat().resolvedOptions().timeZone);
    // Safari on an iPhone shows :active only on a page that listens to touches.
    document.addEventListener("touchstart", () => {}, { passive: true });
  });
  const [failed, setFailed] = createSignal<{ again: () => void }>();
  // oxlint-disable-next-line solid/reactivity -- an app has one theme, from its start on
  const [theme, chooseTheme] = props.appTheme.start();
  // The parts take the words once, and still speak the new language after a change.
  const text = merge(() => props.text);
  const value = merge(props, {
    text,
    get locale() {
      // Day first, as most of the world writes a date.
      return props.locale ?? "en-GB";
    },
    browserZone,
    theme,
    chooseTheme,
    partFailed: (again: (() => void) | false) => void setFailed(again ? { again } : undefined),
  });
  return (
    <UiContext value={value}>
      {/* Kobalte would take the direction of its popups and keys from the language of the browser. */}
      <I18nProvider locale={value.locale}>
        {props.children}
        <Show when={failed()}>
          {(part) => (
            <PartFailed onAgain={() => part().again()} onClose={() => setFailed(undefined)} />
          )}
        </Show>
      </I18nProvider>
    </UiContext>
  );
}

export const useUi = (): UiContextValue => useContext(UiContext);

/** The words of the shared parts. */
export const useText = (): UiText => useContext(UiContext).text;
