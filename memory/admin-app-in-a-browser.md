---
name: admin-app-in-a-browser
description: Looking at a web app in Chrome on a busy machine, and sending a file in a test
metadata:
  type: project
---

**The page stays white in Chrome, with `ERR_NETWORK_CHANGED`.** Docker adds or removes a network, as each run of the integration tests does, and Chrome then gives up every request that is under way. The dev server of vite sends hundreds of files, so a page rarely gets through. Take the build
(`bun run build`, then `dist/server/start.js` with a small proxy that hands `/v1` to the API).

**A `File` of jsdom cannot be sent in a test.** Vitest cannot read its bytes, and the page then says that the server could not be reached. Take `File` from `node:buffer`, as `apps/admin/src/modules/catalog/sources/sources.test.tsx` does.
