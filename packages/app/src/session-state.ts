import { createContext, useContext, type Accessor } from "solid-js";

/** unknown: that is being found out. unreachable: it could not be. */
export type SessionState = "unknown" | "signed-in" | "signed-out" | "unreachable";

/** What reading and saving have to know of the session of the app around them. Its provider gives it. */
export const SessionStateContext = createContext<Accessor<SessionState>>();

export function useSessionState(): Accessor<SessionState> {
  const state = useContext(SessionStateContext);
  if (!state) throw new Error("this needs the session of the app around it");
  return state;
}
