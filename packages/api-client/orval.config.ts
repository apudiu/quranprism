import { defineConfig } from "orval";

export default defineConfig({
  api: {
    input: "./openapi.json",
    output: {
      target: "./src/generated/api.ts",
      schemas: "./src/generated/model",
      mode: "tags-split",
      client: "fetch",
      clean: true,
      override: {
        // The functions answer with the body. What is not 2xx is thrown (src/request.ts).
        fetch: { includeHttpResponseReturnType: false },
        mutator: { path: "./src/request.ts", name: "request" },
      },
    },
  },
});
