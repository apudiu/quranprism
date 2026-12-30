export interface Offered {
  value: string;
  label: string;
  disabled?: boolean;
}

/**
 * The options, with the one the record holds before them if it is not among them:
 * a department that was archived, or a list that is still loading. Without it the
 * control would show and send another one, although nobody touched it.
 */
export function withValue<T extends Offered>(
  options: readonly T[],
  held: readonly ({ value: string; label: string } | undefined)[],
): (T | Offered)[] {
  const missing: Offered[] = [];
  for (const one of held) {
    if (one && ![...options, ...missing].some((o) => o.value === one.value)) missing.push(one);
  }
  return [...missing, ...options];
}

/** What the record's own value is called; undefined when nobody knows. */
export function labelOf(props: {
  options: readonly { value: string; label: string }[];
  defaultValue?: string | null;
  defaultLabel?: string;
}): string | undefined {
  if (!props.defaultValue) return "";
  // oxlint-disable-next-line solid/reactivity -- called where its answer is tracked
  return props.options.find((o) => o.value === props.defaultValue)?.label ?? props.defaultLabel;
}
