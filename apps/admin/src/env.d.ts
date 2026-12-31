import "../file-routes";

declare global {
  interface ImportMetaEnv {
    /** Where the API is, for a build whose pages do not share an address with it. */
    readonly VITE_API_BASE_URL?: string;
    /** Where the web app for listeners is: "https://quranprism.example". */
    readonly VITE_WEB_URL?: string;
  }
}
