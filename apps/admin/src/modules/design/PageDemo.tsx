// The top of a page, and the names and values on it.
import { createTranslator } from "@qp/ui";
import {
  Badge,
  Button,
  DateText,
  Definition,
  DefinitionList,
  PageHeader,
  PersonName,
  Section,
  TabLinks,
  TimeText,
} from "@qp/ui/foundation";
import { Clock, Download, Trash2 } from "@qp/ui/icons";
import { showToast } from "@qp/ui/overlay";
import type { JSX } from "@solidjs/web";
import { For, createSignal } from "solid-js";

import { demoPart } from "~/lib/paths";

import { Sample, Tag, nothing, wait } from "./Sample";
import { words } from "./words.en";

const w = createTranslator(words);
const HERE = demoPart("page");
const CHECKED = "2026-12-12T04:12:00Z";

export function Top(): JSX.Element {
  const [isBusy, setBusy] = createSignal(false);
  const publish = async (): Promise<void> => {
    setBusy(true);
    await wait(1500);
    setBusy(false);
    showToast(w("published"));
  };
  return (
    <Section title={w("top")}>
      <Tag of="pageHeader" class="mb-2" />
      <div class="border-y border-line py-4">
        <PageHeader
          heading={w("surah")}
          back={{ href: HERE, label: w("surahs") }}
          meta={w("surahMeta")}
          actions={[
            { label: w("publish"), onSelect: () => void publish(), busy: isBusy() },
            { label: w("check"), onSelect: nothing },
            { label: w("history"), href: `${HERE}?history`, inMenu: true },
            { label: w("download"), icon: Download, onSelect: nothing, inMenu: true },
            {
              label: w("remove"),
              icon: Trash2,
              variant: "danger",
              onSelect: nothing,
              inMenu: true,
            },
          ]}
        />
      </div>
      <Sample of="backToTop" class="mt-6">
        <p class="text-ink-2">{w("toTopFor")}</p>
      </Sample>
    </Section>
  );
}

export const Ways = (): JSX.Element => (
  <Section title={w("tabs")}>
    <Sample of="tabLinks">
      <TabLinks
        label={w("parts")}
        current={HERE}
        items={[
          { label: w("audio"), href: HERE },
          { label: w("text"), href: `${HERE}?text` },
          { label: w("permissions"), href: `${HERE}?permissions` },
        ]}
      />
    </Sample>
  </Section>
);

export const Values = (): JSX.Element => (
  <Section title={w("values")}>
    <Sample of="definitionList">
      <DefinitionList>
        <Definition label={w("reciter")}>
          <PersonName name={w("yusuf")} href={HERE} />
        </Definition>
        <Definition label={w("language")}>{w("persian")}</Definition>
        <Definition label={w("ayahs")}>
          <span class="figures">110</span>
        </Definition>
        <Definition label={w("recordedOn")}>
          <DateText value="2026-12-04" weekday />
        </Definition>
        <Definition label={w("checkedAt")}>
          <DateText value={CHECKED} zone="Asia/Tehran" />{" "}
          <TimeText value={CHECKED} zone="Asia/Tehran" />
        </Definition>
        <Definition label={w("checkedBy")}>
          <PersonName name={w("longName")} />
        </Definition>
        <Definition label={w("loading")}>{undefined}</Definition>
      </DefinitionList>
    </Sample>
    <Sample of="section" class="mt-6">
      <Section title={w("permissions")} action={<Button size="small">{w("history")}</Button>}>
        <p class="text-ink-2">{w("noteAttn")}</p>
      </Section>
    </Sample>
  </Section>
);

export function Names(): JSX.Element {
  const rows = (): { id: string; name: string; code?: string; state: JSX.Element }[] => [
    { id: "1", name: w("yusuf"), code: "38 / 114", state: <Badge>{w("isPublished")}</Badge> },
    {
      id: "2",
      name: w("longName"),
      code: "114 / 114",
      state: (
        <Badge tone="attn" icon={Clock}>
          {w("isWaiting")}
        </Badge>
      ),
    },
    { id: "3", name: w("persianName"), state: <Badge tone="danger">{w("isRefused")}</Badge> },
    { id: "4", name: w("banglaName"), state: <Badge>{w("isPublished")}</Badge> },
  ];
  return (
    <Section title={w("names")}>
      <Sample of="personNames">
        <ul class="border-t border-line">
          <For each={rows()} keyed={(row) => row.id}>
            {(row) => (
              <li
                class={[
                  "flex min-h-12 items-center justify-between gap-3 border-b border-line md:min-h-10.5",
                  { "selected-row -mx-2 px-2": row().id === "3" },
                ]}
              >
                <PersonName name={row().name} code={row().code} href={HERE} />
                <span class="shrink-0">{row().state}</span>
              </li>
            )}
          </For>
        </ul>
      </Sample>
      <div class="mt-6 flex flex-wrap gap-6">
        <Sample of="badgePlain">
          <Badge>{w("isPublished")}</Badge>
        </Sample>
        <Sample of="badgeAttn">
          <Badge tone="attn" icon={Clock}>
            {w("isWaiting")}
          </Badge>
        </Sample>
        <Sample of="badgeDanger">
          <Badge tone="danger">{w("isRefused")}</Badge>
        </Sample>
      </div>
    </Section>
  );
}
