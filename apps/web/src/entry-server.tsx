import { renderToStream } from "@solidjs/web";
import manifest from "virtual:solid-manifest";

import App from "~/App";
import Document from "~/Document";

/** The whole page, the same for everybody. The headers and what stands around it: server/middleware.ts. */
export function render(request: Request, context?: { nonce?: string }) {
  return renderToStream(
    () => (
      <Document>
        <App />
      </Document>
    ),
    { manifest, nonce: context?.nonce, signal: request.signal },
  );
}
