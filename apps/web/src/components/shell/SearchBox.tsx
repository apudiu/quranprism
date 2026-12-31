import { Search } from "@qp/ui/icons";
import { useLocation, useNavigate } from "@solidjs/router";
import type { JSX } from "@solidjs/web";
import { Show, createEffect } from "solid-js";

import { t } from "~/lib/i18n/t";
import { linkTo } from "~/lib/pages";
import { firstOf, withoutLanguage } from "~/lib/paths";

/** The look of BOX and BARE in @qp/ui/form. Taken from there they bring all of the forms, 20 kB, onto every page. */
const BOX = [
  "flex min-h-12 w-full items-stretch overflow-hidden rounded-control border border-edge bg-surface text-body text-ink transition-colors hover:border-ink-3 md:min-h-10",
  "has-[input:focus-visible]:outline-2 has-[input:focus-visible]:outline-offset-2 has-[input:focus-visible]:outline-ink",
];
const BARE = "w-full min-w-0 grow bg-transparent px-3 py-2 outline-none placeholder:text-ink-3";

/**
 * The search, which is an address: it can be sent to somebody, and works without a script. What
 * was typed stands in it as long as the page shows what was found.
 */
export function SearchBox(props: { class?: string }): JSX.Element {
  const location = useLocation();
  const navigate = useNavigate();
  let input: HTMLInputElement | undefined;
  const asked = (): string =>
    withoutLanguage(location.pathname) === "/search" ? firstOf(location.query.q) : "";
  createEffect(asked, (text) => {
    if (input && input !== document.activeElement) input.value = text;
  });
  return (
    <Show when={linkTo("/search")}>
      {(search) => (
        // oxlint-disable-next-line qp/no-bare-form -- it saves nothing, and has to work without a script
        <form
          role="search"
          action={search()}
          method="get"
          class={props.class}
          onSubmit={(e) => {
            e.preventDefault();
            const text = input?.value.trim() ?? "";
            navigate(text ? `${search()}?q=${encodeURIComponent(text)}` : search());
          }}
        >
          <div class={BOX}>
            <span class="pointer-events-none flex items-center ps-3 text-ink-3">
              <Search />
            </span>
            <input
              ref={(el) => (input = el)}
              type="search"
              name="q"
              autocomplete="off"
              spellcheck="false"
              enterkeyhint="search"
              aria-label={t("search.label")}
              placeholder={t("search.example")}
              defaultValue={asked()}
              class={BARE}
            />
          </div>
        </form>
      )}
    </Show>
  );
}
