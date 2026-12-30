import type { JSX } from "@solidjs/web";

/** "NJ" for Nusrat Jahan: the first letters of the first and the last word. */
export function initials(name: string): string {
  // Without what stands in brackets, which is often the same name in Bangla.
  const words = name
    .replace(/\(.*?\)/g, " ")
    .split(/\s+/)
    .filter((word) => /^[\p{L}\p{N}]/u.test(word));
  const picked = words.length > 1 ? [words[0], words.at(-1)] : words;
  return picked
    .map((word) => [...(word ?? "")][0])
    .join("")
    .toLocaleUpperCase();
}

/** Stands for a person beside their name, which says the same: a screen reader skips it. */
export function Avatar(props: { name: string; size?: "small" }): JSX.Element {
  return (
    <span
      aria-hidden="true"
      class={[
        "inline-flex shrink-0 items-center justify-center rounded-full bg-sunken font-semibold text-ink-2",
        props.size === "small" ? "size-6 text-[0.625rem]" : "size-8 text-small",
      ]}
    >
      {initials(props.name)}
    </span>
  );
}
