/// <reference types="vite/client" />
/// <reference path="../file-routes.d.ts" />

interface ImportMetaEnv {
  /** Where the API is, for a build whose pages do not share an address with it. */
  readonly VITE_API_BASE_URL?: string;
}
