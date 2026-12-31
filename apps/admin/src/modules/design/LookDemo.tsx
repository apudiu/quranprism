// Letters, colours, corners, shadows and icons, each with its name in the code.
import { createTranslator } from "@qp/ui";
import { Button, IconButton, Section } from "@qp/ui/foundation";
import * as icons from "@qp/ui/icons";
import type { JSX } from "@solidjs/web";
import { For } from "solid-js";

import { Sample } from "./Sample";
import { words } from "./words.en";

const w = createTranslator(words);

const SIZES = [
  ["text-title", "26 / 32"],
  ["text-figure", "22 / 32"],
  ["text-heading", "20 / 28"],
  ["text-body", "16 / 24"],
  ["text-table", "15 / 22"],
  ["text-small", "14 / 20"],
  ["text-micro", "13 / 18"],
] as const;
const COLOURS = [
  "bg-page",
  "bg-surface",
  "bg-frame",
  "bg-frame-hover",
  "bg-raised",
  "bg-sunken",
  "bg-press",
  "bg-line",
  "bg-edge",
  "bg-ink",
  "bg-ink-2",
  "bg-ink-3",
  "bg-brand",
  "bg-brand-hover",
  "bg-brand-soft",
  "bg-gold",
  "bg-attn",
  "bg-attn-soft",
  "bg-danger",
  "bg-danger-solid",
  "bg-danger-soft",
];
const SHAPES = [
  "rounded-cell",
  "rounded-control",
  "rounded-dialog",
  "rounded-control shadow-popup",
  "rounded-dialog shadow-dialog",
];

export const Letters = (): JSX.Element => (
  <Section title={w("letters")}>
    <Sample of="letterSizes">
      <ul class="border-t border-line">
        <For each={SIZES}>
          {([size, measure]) => (
            <li class="border-b border-line py-3 md:grid md:grid-cols-[14rem_minmax(0,1fr)] md:items-baseline md:gap-6">
              <p class="text-small text-ink-2">
                <bdi>
                  {size} · {measure}
                </bdi>
              </p>
              <p class={["figures leading-normal", size]}>
                {w("surah")} · <bdi lang="bn">{w("banglaName")}</bdi> ·{" "}
                <bdi lang="fa">{w("persianName")}</bdi> · <bdi>{w("digits")}</bdi>
              </p>
            </li>
          )}
        </For>
      </ul>
    </Sample>
  </Section>
);

export const Verses = (): JSX.Element => (
  <Section title={w("verses")}>
    <p class="mb-4 max-w-prose text-ink-2">{w("versesFor")}</p>
    <Sample of="verse">
      <p class="verse" lang="ar">
        {w("alphabet")}
      </p>
    </Sample>
    <Sample of="meaning" class="mt-6">
      <p class="meaning" lang="en" dir="ltr">
        {w("meaning")} <span class="added-words">{w("addedWords")}</span> {w("meaningEnd")}
      </p>
    </Sample>
  </Section>
);

/** Small pieces, each with its name under it. */
function Pieces(props: { names: string[]; look: string }): JSX.Element {
  return (
    <ul class="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4">
      <For each={props.names}>
        {(name) => (
          <li>
            <div class={["h-14 border border-line", props.look, name]} />
            <p class="mt-1 text-small text-ink-2">
              <bdi>{name}</bdi>
            </p>
          </li>
        )}
      </For>
    </ul>
  );
}

export const Colours = (): JSX.Element => (
  <Section title={w("colours")}>
    <Sample of="colours">
      <Pieces names={COLOURS} look="rounded-cell" />
    </Sample>
  </Section>
);

export const Cover = (): JSX.Element => (
  <Section title={w("cover")}>
    <p class="mb-4 max-w-prose text-ink-2">{w("coverFor")}</p>
    <Sample of="coverBar">
      <div class="cover flex items-center gap-2 border-b-2 border-gold px-4 py-2">
        <p class="me-auto text-heading">{w("quran")}</p>
        <Button variant="quiet">{w("surahs")}</Button>
        <IconButton icon={icons.Search} label={w("search")} />
      </div>
    </Sample>
    <Sample of="coverPassage" class="mt-6">
      <div class="rounded-control bg-brand-soft px-4 py-3">
        <p class="flex items-center gap-2 text-small text-ink-2">
          <icons.Volume class="text-brand" />
          {w("readingNow")}
        </p>
        <p class="verse" lang="ar">
          {w("alphabet")}
        </p>
      </div>
    </Sample>
    <Sample of="coverPlayer" class="mt-6">
      <div class="cover border-t-2 border-gold px-4 py-3">
        <div class="flex items-center gap-2">
          <div class="me-auto min-w-0">
            <p class="font-semibold">
              <bdi>{w("playing")}</bdi>
            </p>
            <p class="text-small text-ink-2">{w("playingBy")}</p>
          </div>
          <IconButton icon={icons.SkipBack} label={w("previous")} />
          <Button variant="primary" icon={icons.Play}>
            {w("play")}
          </Button>
          <IconButton icon={icons.SkipForward} label={w("next")} />
        </div>
      </div>
    </Sample>
  </Section>
);

export const Shapes = (): JSX.Element => (
  <Section title={w("shapes")}>
    <Sample of="shapes">
      <Pieces names={SHAPES} look="bg-raised" />
    </Sample>
  </Section>
);

export const Icons = (): JSX.Element => (
  <Section title={w("iconList")}>
    <Sample of="icons">
      <ul class="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-5">
        <For each={Object.entries(icons)}>
          {([name, Drawing]) => (
            <li class="flex min-w-0 items-center gap-2 text-small text-ink-2">
              <Drawing class="text-ink" />
              <bdi class="truncate">{name}</bdi>
            </li>
          )}
        </For>
      </ul>
    </Sample>
  </Section>
);
