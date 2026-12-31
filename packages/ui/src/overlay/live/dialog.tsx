import * as Kobalte from "@kobalte/core/dialog";
import type { JSX } from "@solidjs/web";
import { Show, createEffect, createMemo, createSignal, flush, untrack } from "solid-js";

import { isMirrored } from "../../direction";
import { X } from "../../icons";
import { useText } from "../../provider";
import { useAskLeave } from "../AskLeave";
import { atRiskIn } from "../at-risk";
import type { DialogProps } from "../Dialog";
import { DialogFoot } from "../foot";
import { ASKS_TO_CLOSE, giveBack, isInside } from "../opener";
import { ignoreEarly } from "./early";

export const SCRIM =
  "fixed inset-0 z-40 bg-scrim data-expanded:animate-fade-in data-closed:animate-fade-out";

const BOX = "fixed flex flex-col bg-raised outline-none";

/** Where the page keeps its navigation at the side; below that a sheet covers too much. */
const HAS_ROOM = "(width >= 64rem)";

/** What of the page has to end where the sheet beside it begins, or it could not be reached. */
const ENDS_BEFORE = ".ends-before-sheet";

/** Says how much of those the sheet covers, for the class in kit.css. */
function sayCovered(box: HTMLElement): void {
  const page = document.querySelector(ENDS_BEFORE)?.parentElement?.getBoundingClientRect();
  // Between the edge the sheet stands at and the end of the page.
  const free = !page ? Infinity : isMirrored(box) ? page.left : window.innerWidth - page.right;
  // Not where it is now: it is still coming in.
  const covers = Math.max(0, box.offsetWidth - free);
  document.documentElement.style.setProperty("--covered", `${covers}px`);
}

const SHAPES = {
  dialog:
    "inset-0 data-expanded:animate-rise-in data-closed:animate-rise-out md:inset-auto md:top-1/2 md:left-1/2 md:max-h-[calc(100dvh-4rem)] md:w-120 md:-translate-1/2 md:rounded-dialog md:border md:border-line md:shadow-dialog",
  // Its own page would be too much, and a sheet at the side too narrow.
  wide: "inset-0 data-expanded:animate-rise-in data-closed:animate-rise-out md:inset-auto md:top-1/2 md:left-1/2 md:max-h-[calc(100dvh-4rem)] md:w-160 md:-translate-1/2 md:rounded-dialog md:border md:border-line md:shadow-dialog",
  sheet:
    "inset-x-0 bottom-0 max-h-[85dvh] rounded-t-dialog border-t border-line shadow-dialog data-expanded:animate-up-in data-closed:animate-up-out md:inset-y-0 md:end-0 md:start-auto md:max-h-none md:w-120 md:rounded-none md:border-t-0 md:border-s md:data-expanded:animate-side-in md:data-closed:animate-side-out",
};

/**
 * Where typing starts: the first field, the day of a calendar, or the box itself,
 * which then says its title. Not the cross, although it comes first.
 */
function focusInside(box: HTMLElement | undefined): void {
  const fields = box?.querySelectorAll<HTMLElement>(
    "[autofocus], [role=gridcell][tabindex='0'], input:not([type=hidden], [hidden], :disabled), select:not(:disabled), textarea:not(:disabled)",
  );
  // A form that is held takes no focus, and it would stay on the page behind.
  const field = [...(fields ?? [])].find((el) => !el.closest("[inert]"));
  (field ?? box)?.focus({ preventScroll: true });
}

/** How much of the bottom of the screen the phone's keyboard covers. Zooming in is no keyboard. */
function covered(): number {
  const seen = window.visualViewport;
  if (!seen || seen.scale >= 1.05) return 0;
  return Math.max(0, Math.round(window.innerHeight - seen.height - seen.offsetTop));
}

/**
 * Whether head and foot take more than half of the height there is: a low screen, large
 * text, or a keyboard over the lower part. If they stayed in sight they would leave only
 * a strip for what the box is about. A little less than that does not change it back,
 * because a scroll bar makes the lines shorter.
 */
function isTight(
  box: HTMLElement,
  keys: number,
  fixed: (HTMLElement | undefined)[],
  was: boolean,
): boolean {
  const most = parseFloat(getComputedStyle(box).maxHeight);
  const room = Math.min(Number.isNaN(most) ? Infinity : most, window.innerHeight) - keys;
  const taken = fixed.reduce((sum, el) => sum + (el?.offsetHeight ?? 0), 0);
  return taken > room * (was ? 0.45 : 0.5);
}

/**
 * A dialog and a sheet are the same thing in another shape. The sheet is not
 * Kobalte's Drawer: 2.1.1 drops onOpenAutoFocus, onCloseAutoFocus and
 * onInteractOutside, so it can neither start in the first field nor keep what
 * was typed when somebody presses beside it.
 */
export function DialogBox(
  props: DialogProps & {
    shape: keyof typeof SHAPES;
    beside?: string;
    opener: () => HTMLElement | null;
  },
): JSX.Element {
  const text = useText();
  const [ask, Question] = useAskLeave();
  const [foot, setFoot] = createSignal<HTMLElement | undefined>(undefined, { ownedWrite: true });
  const [live, setLive] = createSignal<HTMLElement | undefined>(undefined, { ownedWrite: true });
  /** The whole box scrolls, head and foot with it. */
  const [isWhole, setWhole] = createSignal(false);
  let head: HTMLElement | undefined;
  let body: HTMLElement | undefined;
  let box: HTMLElement | undefined;
  let isEarly: (e: Event) => boolean = () => false;

  const close = (): void => {
    const risk = atRiskIn(box);
    if (risk === "saving" && props.staysWhileSaving) ask(risk, undefined);
    // oxlint-disable-next-line solid/reactivity -- runs once somebody answered
    else if (risk) ask(risk, () => props.onOpenChange(false));
    else props.onOpenChange(false);
  };

  /** The list beside it stays in use. It is so from when it opens until it is gone. */
  const isBeside = createMemo<boolean>((was) =>
    props.open
      ? untrack(() => props.beside !== undefined && matchMedia(HAS_ROOM).matches)
      : (was ?? false),
  );
  // Kobalte moves the focus only for a box that locks the page.
  createEffect(
    () => (props.open && isBeside() ? live() : undefined),
    (el) => {
      if (!el) return;
      const look = (): void => sayCovered(el);
      look();
      window.addEventListener("resize", look);
      // A menu of the page asks for its place.
      el.addEventListener(ASKS_TO_CLOSE, close);
      return () => {
        window.removeEventListener("resize", look);
        el.removeEventListener(ASKS_TO_CLOSE, close);
        document.documentElement.style.removeProperty("--covered");
        const at = document.activeElement;
        // Whoever is in the list by now stays there.
        if (!at || at === document.body || el.contains(at)) giveBack(props.opener());
      };
    },
  );
  createEffect(
    () => (props.open && isBeside() && live() ? props.beside : undefined),
    (about) => {
      if (about === undefined) return;
      body?.scrollTo?.({ top: 0 });
      let frame = 0;
      const start = (wasAsked: boolean): void => {
        frame = requestAnimationFrame(() => {
          // The question about what was typed gives the focus to the list first.
          const isAsked = document.querySelector("[role=alertdialog]") !== null;
          if (isAsked || wasAsked) return start(isAsked);
          if (!isInside(box)) focusInside(box);
          document
            .querySelector("[role=gridcell][aria-current=true]")
            ?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
        });
      };
      start(false);
      return () => cancelAnimationFrame(frame);
    },
  );

  createEffect(
    () => [live(), foot()] as const,
    ([el, footer]) => {
      if (!el) return;
      const look = (): void => {
        // One in the middle of a large screen is not on the bottom, where the keyboard is.
        const keys = getComputedStyle(el).bottom === "0px" ? covered() : 0;
        const room = keys ? `${keys}px` : "";
        const was = untrack(isWhole);
        // A foot of words only covers what the finger has just pressed, so it stays there.
        const isWords = !!footer?.firstElementChild && !footer.querySelector("button, a, input");
        const is = !isWords && isTight(el, keys, [head, footer], was);
        if (is === was && el.style.paddingBottom === room) return;
        el.style.paddingBottom = room;
        setWhole(is);
        flush();
        // Somebody is typing, and the keyboard came or went.
        const at = document.activeElement;
        if (at !== el && el.contains(at)) at?.scrollIntoView({ block: "nearest" });
      };
      const observer = new ResizeObserver(look);
      for (const part of [el, head, footer]) if (part) observer.observe(part);
      const seen = window.visualViewport;
      window.addEventListener("resize", look);
      seen?.addEventListener("resize", look);
      return () => {
        observer.disconnect();
        window.removeEventListener("resize", look);
        seen?.removeEventListener("resize", look);
      };
    },
  );

  return (
    <Kobalte.Root
      open={props.open}
      modal={!isBeside()}
      onOpenChange={(open) => {
        if (open) props.onOpenChange(true);
        else close();
      }}
    >
      <Kobalte.Portal>
        <Show when={!isBeside()}>
          <Kobalte.Overlay class={SCRIM} />
        </Show>
        <Kobalte.Content
          ref={(el: HTMLElement) => {
            box = el;
            setLive(el);
            isEarly = ignoreEarly(el);
          }}
          class={[
            BOX,
            // Over the page, and under whatever the page opens meanwhile.
            isBeside() ? "z-25" : "z-50",
            SHAPES[props.shape],
            { "overflow-y-auto overscroll-contain": isWhole() },
          ]}
          onOpenAutoFocus={(e) => {
            e.preventDefault();
            // Kobalte asks again when something in it is made anew, also while it closes.
            if (props.open && !isInside(box)) focusInside(box);
          }}
          onCloseAutoFocus={(e) => {
            e.preventDefault();
            giveBack(props.opener());
          }}
          onEscapeKeyDown={(e) => {
            // Kobalte's tabs mark the key as used, although they do nothing with it.
            const onTab = e.target instanceof Element && e.target.closest("[role=tab]");
            if (e.defaultPrevented && onTab) close();
          }}
          onInteractOutside={(e) => {
            // A stray press must not lose what was typed.
            if (isBeside() || atRiskIn(box) || isEarly(e.detail.originalEvent)) e.preventDefault();
          }}
        >
          <header ref={(el) => void (head = el)} class="shrink-0 px-4 pt-3 pb-4 md:px-6 md:pt-5">
            <div class="flex items-start justify-between gap-4">
              <Kobalte.Title class="pt-2 text-heading leading-[1.4] [overflow-wrap:anywhere] md:pt-1">
                {props.title}
              </Kobalte.Title>
              <Kobalte.CloseButton
                aria-label={text.close}
                class="-me-2 inline-flex size-11 shrink-0 items-center justify-center rounded-control text-ink-2 hover:bg-sunken hover:text-ink md:size-9"
              >
                <X />
              </Kobalte.CloseButton>
            </div>
            <Show when={props.description}>
              <Kobalte.Description class="mt-1 text-ink-2">{props.description}</Kobalte.Description>
            </Show>
          </header>
          <div
            ref={(el) => void (body = el)}
            class={[
              "grow px-4 pb-6 md:px-6",
              isWhole() ? "shrink-0" : "min-h-0 overflow-y-auto overscroll-contain",
            ]}
          >
            <DialogFoot value={foot}>{props.children}</DialogFoot>
          </div>
          <div
            ref={(el) => void setFoot(el)}
            class="flex shrink-0 flex-col-reverse gap-2 border-t border-line px-4 py-3 empty:hidden md:flex-row md:justify-end md:px-6"
          >
            {props.footer}
          </div>
          <Question />
        </Kobalte.Content>
      </Kobalte.Portal>
    </Kobalte.Root>
  );
}
