// Every shared part in its states, one page for each kind, with an index of the kinds on top.
// In development only: router.ts leaves it out of a build. For looking at (docs/DESIGN.md).
import { createTranslator } from "@qp/ui";
import { NotFound } from "@qp/ui/feedback";
import { Button, TabLinks, ThemeSwitch } from "@qp/ui/foundation";
import { PALETTES, showPalette, type Palette } from "@qp/ui/palettes";
import { useParams } from "@solidjs/router";
import type { JSX } from "@solidjs/web";
import {
  For,
  Show,
  createEffect,
  createMemo,
  createSignal,
  onCleanup,
  type Component,
} from "solid-js";

import { Lists } from "~/components/Lists";
import { Page } from "~/components/Page";
import { LOCALE } from "~/lib/i18n";
import { demoPart } from "~/lib/paths";
import { AppUi } from "~/lib/ui";

import { Kinds, Places, WithoutWords } from "./ButtonsDemo";
import { Changes, Full, Waiting, Wide } from "./DataDemo";
import { Fields, Switches } from "./FormDemo";
import { Inputs } from "./InputsDemo";
import { Colours, Icons, Letters, Shapes, Verses } from "./LookDemo";
import { Banners, Nothing, Notes, Steps, Toasts, Wrong } from "./MessagesDemo";
import { Popups } from "./OpensDemo";
import { Names, Top, Values, Ways } from "./PageDemo";
import { words } from "./words.en";

const w = createTranslator(words);

interface Part {
  /** Its place in the page, for the links to it. */
  id: string;
  /** The heading it has itself. */
  title: string;
  show: Component;
}
type Kind = "look" | "page" | "buttons" | "lists" | "opens" | "messages" | "forms";

/** In the order of docs/DESIGN.md. */
export const KINDS: { id: Kind; parts: Part[] }[] = [
  {
    id: "look",
    parts: [
      { id: "letters", title: w("letters"), show: Letters },
      { id: "verses", title: w("verses"), show: Verses },
      { id: "colours", title: w("colours"), show: Colours },
      { id: "shapes", title: w("shapes"), show: Shapes },
      { id: "icons", title: w("iconList"), show: Icons },
    ],
  },
  {
    id: "page",
    parts: [
      { id: "top", title: w("top"), show: Top },
      { id: "tabs", title: w("tabs"), show: Ways },
      { id: "values", title: w("values"), show: Values },
      { id: "names", title: w("names"), show: Names },
    ],
  },
  {
    id: "buttons",
    parts: [
      { id: "kinds", title: w("kinds"), show: Kinds },
      { id: "icons", title: w("iconsAndMenus"), show: WithoutWords },
      { id: "places", title: w("places"), show: Places },
    ],
  },
  {
    id: "lists",
    parts: [
      { id: "table", title: w("table"), show: Full },
      { id: "wide", title: w("wide"), show: Wide },
      { id: "waiting", title: w("waiting"), show: Waiting },
      { id: "changes", title: w("changes"), show: Changes },
    ],
  },
  { id: "opens", parts: [{ id: "all", title: w("popups"), show: Popups }] },
  {
    id: "messages",
    parts: [
      { id: "notes", title: w("notes"), show: Notes },
      { id: "wrong", title: w("wrong"), show: Wrong },
      { id: "toasts", title: w("toasts"), show: Toasts },
      { id: "banners", title: w("banners"), show: Banners },
      { id: "steps", title: w("steps"), show: Steps },
      { id: "nothing", title: w("states"), show: Nothing },
    ],
  },
  {
    id: "forms",
    parts: [
      { id: "form", title: w("form"), show: Fields },
      { id: "switches", title: w("switches"), show: Switches },
      { id: "inputs", title: w("inputs"), show: Inputs },
    ],
  },
];

/** One of a few, for these pages alone. */
function Choice<T extends string>(props: {
  label: string;
  options: readonly T[];
  nameOf: (option: T) => string;
  value: T;
  onChoose: (option: T) => void;
}): JSX.Element {
  return (
    <div role="group" aria-label={props.label} class="flex flex-wrap items-center gap-2">
      <span class="text-small text-ink-2">{props.label}</span>
      <For each={props.options}>
        {(option) => (
          <Button
            size="small"
            aria-pressed={props.value === option ? "true" : "false"}
            class={props.value === option ? "bg-brand-soft!" : undefined}
            onClick={() => props.onChoose(option)}
          >
            {props.nameOf(option)}
          </Button>
        )}
      </For>
    </div>
  );
}

const DIRECTIONS = ["ltr", "rtl"] as const;
type Direction = (typeof DIRECTIONS)[number];
// Outside the page: from one kind to the next they stay as they were chosen.
const [palette, setPalette] = createSignal<Palette>("green");
const [direction, setDirection] = createSignal<Direction>("ltr");

export default function DesignPage(): JSX.Element {
  createEffect(palette, showPalette);
  createEffect(direction, (dir) => void (document.documentElement.dir = dir));
  onCleanup(() => {
    showPalette("green");
    document.documentElement.removeAttribute("dir");
  });
  return (
    // Persian has no words here yet, but it turns what opens, the keys, and the figures.
    <AppUi locale={direction() === "rtl" ? "fa" : LOCALE}>
      <Pages />
    </AppUi>
  );
}

function Pages(): JSX.Element {
  const params = useParams<{ kind?: string }>();
  const kind = createMemo(() =>
    params.kind === undefined ? KINDS[0] : KINDS.find((k) => k.id === params.kind),
  );
  return (
    <Page width="wide" title={w("title")}>
      <div class="flex flex-wrap items-center gap-x-6 gap-y-3">
        <ThemeSwitch />
        <Choice
          label={w("settings.palette")}
          options={PALETTES}
          nameOf={(name) => w(`settings.palettes.${name}`)}
          value={palette()}
          onChoose={setPalette}
        />
        <Choice
          label={w("settings.direction")}
          options={DIRECTIONS}
          nameOf={(name) => w(`settings.${name}`)}
          value={direction()}
          onChoose={setDirection}
        />
      </div>
      <div class="mt-4">
        <TabLinks
          label={w("index.label")}
          current={demoPart(kind()?.id ?? "")}
          items={KINDS.map(({ id }) => ({ label: w(`index.${id}`), href: demoPart(id) }))}
        />
      </div>
      <Show when={kind()} keyed fallback={<NotFound text={w("notFound")} />}>
        {(open) => (
          <Lists>
            <Show when={open.parts.length > 1}>
              <nav aria-label={w("onThisPage")} class="mt-4">
                <ul class="flex flex-wrap gap-x-6 gap-y-2">
                  <For each={open.parts}>
                    {(part) => (
                      <li>
                        <a
                          href={`#${part.id}`}
                          class="touch-target text-small font-semibold text-brand underline underline-offset-2"
                        >
                          {part.title}
                        </a>
                      </li>
                    )}
                  </For>
                </ul>
              </nav>
            </Show>
            <For each={open.parts}>
              {(part) => (
                <div id={part.id} class="scroll-mt-4">
                  <part.show />
                </div>
              )}
            </For>
          </Lists>
        )}
      </Show>
    </Page>
  );
}
