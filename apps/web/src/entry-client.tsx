import { hydrate } from "@solidjs/web";

import App from "~/App";
import Document from "~/Document";
import { loadTaken } from "~/lib/i18n";
import { startWorker } from "~/lib/worker";

const start = (): void =>
  void hydrate(
    () => (
      <Document>
        <App />
      </Document>
    ),
    document,
  );

// The page can be read before it is taken over, and that needs the words that are on it. Without
// them it is taken over all the same: what the server wrote stays, and they are asked for again.
const files = [...document.querySelectorAll<HTMLLinkElement>("link[data-texts]")];
loadTaken(files.map((link) => link.dataset.texts!)).then(start, start);
startWorker();
