import { onDemand } from "@qp/ui/overlay";
import { createEffect, type Accessor } from "solid-js";

/**
 * What a menu shows, fetched with the first sign of use: nobody needs it to listen, and it would weigh
 * on every page. When it cannot be had, the menu is closed again, so that the next press tries anew.
 */
export function useBox<T>(
  menu: { isOpen: Accessor<boolean>; close: () => void },
  load: () => Promise<T>,
): Accessor<T | undefined> {
  const [box, getBox] = onDemand(load);
  createEffect(menu.isOpen, (isOpen) => {
    if (!isOpen) return;
    void getBox().then((part) => {
      if (!part) menu.close();
    });
  });
  return box;
}
