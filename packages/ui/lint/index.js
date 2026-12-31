// The lint rules every workspace shares. An app extends this in its
// oxlint.config.ts and has to repeat `ignorePatterns`: `extends` leaves them out.
import solid from "eslint-plugin-solid/configs/v2";

export { operations } from "./api-calls.js";

const SOURCE = ["src/**/*.{ts,tsx}"];
const TESTS = ["src/**/*.test.{ts,tsx}", "src/lib/testing*.tsx"];
/** Where an app keeps its session and its query wrappers. */
const LIB = ["src/lib/**"];

const THROUGH_HOOKS =
  "Read through useApiQuery or useApiInfiniteQuery (src/lib/api-query.ts), and save through useApiMutation (src/lib/api-mutation.ts).";
const SESSION =
  "Sign in and out through the session of the app (src/lib): whoever else sets the token leaves the page with the answers of somebody else.";

/** A name that begins with "_" is reported too: what nobody uses goes. */
const UNUSED = {
  varsIgnorePattern: "^$",
  argsIgnorePattern: "^$",
  caughtErrorsIgnorePattern: "^$",
  destructuredArrayIgnorePattern: "^$",
};

/** A warning is read by nobody after the first day: each is an error, or off. */
const SOLID = Object.fromEntries(
  Object.entries(solid.rules).map(([rule, level]) => [rule, level === 1 ? "error" : level]),
);

export default {
  plugins: ["typescript"],
  // Only what is named here: otherwise a new release brings rules of its own.
  categories: { correctness: "off" },
  // As addresses, because oxlint would look for them from the app that extends this.
  jsPlugins: [
    { name: "qp", specifier: import.meta.resolve("./plugin.js") },
    { name: "solid", specifier: import.meta.resolve("eslint-plugin-solid") },
  ],
  settings: solid.settings,
  // file-routes.d.ts is written by the build.
  ignorePatterns: ["dist/", "node_modules/", "file-routes.d.ts"],
  rules: {
    // What typescript-eslint calls recommended.
    "no-var": "error",
    "prefer-const": "error",
    "prefer-rest-params": "error",
    "prefer-spread": "error",
    "typescript/ban-ts-comment": "error",
    "typescript/no-array-constructor": "error",
    "typescript/no-duplicate-enum-values": "error",
    "typescript/no-empty-object-type": "error",
    "typescript/no-explicit-any": "error",
    "typescript/no-extra-non-null-assertion": "error",
    "typescript/no-misused-new": "error",
    "typescript/no-namespace": "error",
    "typescript/no-non-null-asserted-optional-chain": "error",
    "typescript/no-require-imports": "error",
    "typescript/no-this-alias": "error",
    "typescript/no-unnecessary-type-constraint": "error",
    "typescript/no-unsafe-declaration-merging": "error",
    "typescript/no-unsafe-function-type": "error",
    "typescript/no-unused-expressions": "error",
    "typescript/no-unused-vars": ["error", UNUSED],
    "typescript/no-wrapper-object-types": "error",
    "typescript/prefer-as-const": "error",
    "typescript/prefer-namespace-keyword": "error",
    "typescript/triple-slash-reference": "error",
    // These know the types, and run only with --type-aware (the script "lint").
    "typescript/await-thenable": "error",
    "typescript/no-array-delete": "error",
    "typescript/no-deprecated": "error",
    "typescript/no-duplicate-type-constituents": "error",
    "typescript/no-floating-promises": "error",
    "typescript/no-for-in-array": "error",
    "typescript/no-implied-eval": "error",
    "typescript/no-misused-promises": "error",
    "typescript/no-redundant-type-constituents": "error",
    "typescript/no-unnecessary-template-expression": "error",
    "typescript/no-unnecessary-type-arguments": "error",
    "typescript/no-unnecessary-type-assertion": "error",
    "typescript/no-unsafe-enum-comparison": "error",
    "typescript/no-unsafe-unary-minus": "error",
    "typescript/only-throw-error": "error",
    "typescript/prefer-promise-reject-errors": "error",
    "typescript/restrict-plus-operands": "error",
    "typescript/restrict-template-expressions": "error",
    // Each value has its case, or there is a default.
    "typescript/switch-exhaustiveness-check": [
      "error",
      { considerDefaultExhaustiveForUnions: true },
    ],
  },
  overrides: [
    {
      // Nothing of the type "any" goes on from here unseen.
      files: SOURCE,
      excludeFiles: [...TESTS, "src/**/testing*.{ts,tsx}"],
      rules: {
        "typescript/no-unsafe-argument": "error",
        "typescript/no-unsafe-assignment": "error",
        "typescript/no-unsafe-call": "error",
        "typescript/no-unsafe-member-access": "error",
        "typescript/no-unsafe-return": "error",
      },
    },
    {
      files: SOURCE,
      rules: SOLID,
    },
    // A test reads a value when it wants to, and no page goes on from there.
    { files: TESTS, rules: { "solid/reactivity": "off" } },
    {
      files: SOURCE,
      // The dictionaries are where the text lives, and tests quote it.
      excludeFiles: ["src/**/*.en.ts", ...TESTS],
      rules: { "qp/no-literal-text": "error" },
    },
    {
      files: SOURCE,
      excludeFiles: TESTS,
      rules: {
        "qp/no-bare-form": "error",
        "qp/no-bare-note": "error",
        "qp/no-tests-in-glob": "error",
        "qp/form-record": "error",
        "qp/spacing-steps": "error",
        "qp/logical-sides": "error",
        "qp/own-look": "error",
      },
    },
    { files: SOURCE, rules: { "qp/ui-imports": "error", "qp/area-imports": "error" } },
    {
      // The wrappers themselves. api-query.ts explains why a bare query breaks the page.
      files: LIB,
      excludeFiles: ["src/lib/api-query.ts"],
      rules: {
        "no-restricted-imports": [
          "error",
          {
            paths: [
              {
                name: "@tanstack/solid-query",
                importNames: ["useQuery", "useQueries", "useInfiniteQuery", "useMutation"],
                message: THROUGH_HOOKS,
              },
            ],
          },
        ],
      },
    },
    {
      files: SOURCE,
      excludeFiles: [...LIB, ...TESTS],
      rules: {
        "no-restricted-imports": [
          "error",
          {
            paths: [
              {
                // A list of what is allowed: any other name reaches the cache.
                name: "@tanstack/solid-query",
                allowImportNames: ["QueryClientProvider"],
                message: THROUGH_HOOKS,
              },
              { name: "@tanstack/query-core", message: THROUGH_HOOKS },
              {
                name: "@qp/api-client",
                importNames: ["configure", "restoreSession", "setAccessToken"],
                message: SESSION,
              },
              {
                name: "@solidjs/web",
                importNames: ["clientOnly"],
                message:
                  "The server renders every page, so that it can be found and read at once. Load a part with lazy(), and start what needs a browser in onSettled.",
              },
            ],
          },
        ],
        "no-restricted-globals": [
          "error",
          ...["fetch", "XMLHttpRequest", "EventSource"].map((name) => ({
            name,
            message: THROUGH_HOOKS,
          })),
        ],
        "no-restricted-properties": [
          "error",
          ...["window", "globalThis", "self"].flatMap((object) =>
            ["fetch", "XMLHttpRequest", "EventSource"].map((property) => ({
              object,
              property,
              message: THROUGH_HOOKS,
            })),
          ),
        ],
      },
    },
  ],
};

/** Only for an app that has the query wrappers in src/lib. */
export const apiCallsThroughHooks = {
  files: SOURCE,
  excludeFiles: TESTS,
  rules: { "qp/api-calls": "error" },
};
