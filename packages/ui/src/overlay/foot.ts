import { createContext, type Accessor } from "solid-js";

/** The fixed foot of the dialog around this, where a form puts its buttons. */
export const DialogFoot = createContext<Accessor<HTMLElement | undefined> | null>(null);
