import type { JSX } from "@solidjs/web";

/** A figure in a list. On the phone no header stands over it, so it brings its own name. */
export function Labelled(props: { label: string; children: JSX.Element }): JSX.Element {
  return (
    <>
      <span class="md:hidden">{props.label} </span>
      {props.children}
    </>
  );
}
