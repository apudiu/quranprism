// A tab of an app that has nothing of its own but a session. The apps' own do more, and have their tests.
import { getMe, logIn, logOut, restoreSession, setAccessToken } from "@qp/api-client";
import { UiProvider } from "@qp/ui";
import { words } from "@qp/ui/testing/words";
import { AppTheme } from "@qp/ui/theme";
import { render, type JSX } from "@solidjs/web";
import { QueryClientProvider, type QueryClient } from "@tanstack/solid-query";
import { createSignal } from "solid-js";

import { useApiQuery } from "../api-query";
import { guardLeave, onLayer } from "../menu";
import { createQueryClient, whenDisabled } from "../query";
import { SessionStateContext, type SessionState } from "../session-state";
import { showsIn } from "./fake-api";

export { fakeBrowser, listOf, onScreen, signedInAs, until, type FakeAPI } from "./fake-api";

export interface Tab {
  root: HTMLElement;
  cache: QueryClient;
  session: { signIn: (email: string) => Promise<void>; signOut: () => Promise<void> };
  shows(text: string): Promise<void>;
  close(): void;
}

const appTheme = new AppTheme("test");

/** What every app asks once, and asks again after a refusal. */
function Me(): JSX.Element {
  useApiQuery(() => ({ queryKey: ["me"], queryFn: ({ signal }) => getMe({ signal }) }));
  return undefined;
}

export function openTab(Content: () => JSX.Element): Tab {
  const cache = createQueryClient();
  const [state, setState] = createSignal<SessionState>("unknown");
  const end = (): void => {
    setAccessToken(undefined);
    setState("signed-out");
    cache.clear();
  };
  whenDisabled(end);
  restoreSession().then(
    (isIn) => void setState(isIn ? "signed-in" : "signed-out"),
    () => void setState("unreachable"),
  );
  const root = document.body.appendChild(document.createElement("div"));
  const dispose = render(
    () => (
      <QueryClientProvider client={cache}>
        <SessionStateContext value={state}>
          <UiProvider
            text={words}
            appTheme={appTheme}
            errorText={String}
            guardLeave={guardLeave}
            onLayer={onLayer}
          >
            <Me />
            <Content />
          </UiProvider>
        </SessionStateContext>
      </QueryClientProvider>
    ),
    root,
  );
  return {
    root,
    cache,
    session: {
      async signIn(email) {
        const { access_token } = await logIn({ email, password: "x" });
        setAccessToken(access_token);
        setState("signed-in");
      },
      async signOut() {
        end();
        await logOut().catch(() => undefined);
      },
    },
    shows: (text) => showsIn(root, text),
    close() {
      dispose();
      // The next test is a browser of its own.
      setAccessToken(undefined);
      root.remove();
    },
  };
}
