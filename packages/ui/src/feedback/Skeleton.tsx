import type { JSX } from "@solidjs/web";
import { Repeat } from "solid-js";

import { useText } from "../provider";

/**
 * The place of something that is still loading, one line high unless `class`
 * says otherwise. Give it the size of what will be there: that is what keeps the
 * page still. Nobody reads it out; the region around it says aria-busy.
 */
export function Skeleton(props: { class?: string }): JSX.Element {
  return (
    <span
      aria-hidden="true"
      class={["block h-4 animate-breathe rounded-cell bg-line", props.class]}
    />
  );
}

/** Lines of text, or rows of a list, that are still loading. */
export function SkeletonLines(props: {
  count: number;
  /** For each line, such as the height of a row. */
  class?: string;
}): JSX.Element {
  const text = useText();
  return (
    <div>
      <Repeat count={props.count}>
        {(i) => (
          <div class={["flex h-8 items-center", props.class]}>
            {/* Uneven, as text is. */}
            <Skeleton class={["w-3/5", "w-4/5", "w-2/5"][i % 3]} />
          </div>
        )}
      </Repeat>
      <p class="animate-late text-small text-ink-2">{text.slow}</p>
    </div>
  );
}
