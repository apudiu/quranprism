import { createSignal, flush } from "solid-js";
import { expect, it } from "vitest";

import { DataProvider, useDataText, type DataText } from "./data/settings";
import { useText } from "./provider";
import { dataWords } from "./testing/data-words";
import { show } from "./testing/render";
import { words } from "./testing/words";

it("the shared parts speak the new language at once (LOC-4)", () => {
  const [ui, setUi] = createSignal(words);
  const [data, setData] = createSignal<DataText>(dataWords);
  const Parts = () => {
    // Taken once, as every part does it.
    const text = useText();
    const list = useDataText();
    return (
      <p>
        {text.close}, {text.themes.dark}, {list.shown(2)}
      </p>
    );
  };
  const { root } = show(
    () => (
      <DataProvider text={data()}>
        <Parts />
      </DataProvider>
    ),
    {
      get text() {
        return ui();
      },
    },
  );
  expect(root.textContent).toBe("Close, Dark, 2 shown");
  setUi({ ...words, close: "Fermer", themes: { ...words.themes, dark: "Sombre" } });
  setData({ ...dataWords, shown: (count) => `${count} affichés` });
  flush();
  expect(root.textContent).toBe("Fermer, Sombre, 2 affichés");
});
