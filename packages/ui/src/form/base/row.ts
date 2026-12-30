import { createMemo, type Accessor } from "solid-js";

/**
 * The row of a list that a dialog is open on, by its id. It stays while the id
 * does, also when the list is read again without it: a request that was decided
 * leaves the open ones, and what was typed about it, and what became of the save,
 * have to stay in sight.
 *
 * `const row = useRow(() => decided(), () => requests.data)`, and then
 * `<Dialog open={decided() !== undefined}>` with `<Form record={row()}>` in it.
 */
export function useRow<R extends { readonly id: string }>(
  id: Accessor<string | undefined>,
  rows: Accessor<readonly R[] | undefined>,
): Accessor<R | undefined> {
  return createMemo<R | undefined>((last) => {
    const wanted = id();
    if (wanted === undefined) return undefined;
    return rows()?.find((row) => row.id === wanted) ?? (last?.id === wanted ? last : undefined);
  });
}
