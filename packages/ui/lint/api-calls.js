// A request to the API belongs to useApiQuery or useApiMutation. Made in a memo
// it runs on the server; made in an event handler it skips the guard against a
// double click, and the page never learns that its lists are old.
//
// The client has one function for each operation of the API. What a function does
// is read from the description that the client is made of, so a new route is
// covered as soon as it is there.
import { readFileSync } from "node:fs";

const CLIENT = "@qp/api-client";
const DESCRIPTION = new URL("../../api-client/openapi.json", import.meta.url);

/** Routes that only ask, and have a body: what something would do, and whether something is right. */
const QUESTIONS = /\/(preview|verify)$/;

const kindOf = (method, path) => {
  if (method === "get" || method === "head") return "read";
  // As a save it would make every answer on the page old, and hold the forms.
  return method === "post" && QUESTIONS.test(path) ? "question" : "write";
};

/** The name the generator gives: "list-groups" is listGroups. */
const nameOf = (operationId) => operationId.replace(/-(\w)/g, (_, letter) => letter.toUpperCase());

/** What each function of the client does: { listGroups: "read", createGroup: "write", … }. */
export function operationsOf(description) {
  const { paths } = JSON.parse(readFileSync(description, "utf8"));
  const found = {};
  for (const [path, methods] of Object.entries(paths)) {
    for (const [method, operation] of Object.entries(methods)) {
      if (operation.operationId) found[nameOf(operation.operationId)] = kindOf(method, path);
    }
  }
  return found;
}

/** The functions of our client. */
export const operations = operationsOf(DESCRIPTION);

/** "queryFn" or "mutationFn", whichever the node is written in and is nearest. */
function wrapper(node) {
  for (let n = node; n.parent; n = n.parent) {
    const { parent } = n;
    // Only its value: a name before the colon is no call.
    if (parent.type !== "Property" || parent.value !== n) continue;
    if (parent.parent.type !== "ObjectExpression" || parent.computed) continue;
    const name = parent.key.type === "Literal" ? parent.key.value : parent.key.name;
    if (name === "queryFn" || name === "mutationFn") return name;
  }
  return undefined;
}

/** Where a kind may be asked. */
const PLACES = {
  read: ["queryFn"],
  question: ["queryFn", "mutationFn"],
  write: ["mutationFn"],
};

export const apiCalls = {
  meta: {
    type: "problem",
    docs: { description: "require API requests to be made inside useApiQuery and useApiMutation" },
    messages: {
      read: "Read the API inside the queryFn of useApiQuery or useApiInfiniteQuery.",
      question: "Ask this inside the queryFn of useApiQuery, or the mutationFn of useApiMutation.",
      write: "Change something through the API inside the mutationFn of useApiMutation.",
      whole: `Import the functions of ${CLIENT} by their names, where they are used.`,
    },
    schema: [
      {
        type: "object",
        // Another description than that of our client: for the tests.
        properties: { description: { type: "string" } },
        additionalProperties: false,
      },
    ],
  },
  create(context) {
    const other = context.options[0]?.description;
    const kinds = other ? operationsOf(new URL(other)) : operations;
    // Types send nothing.
    const isClient = (node) =>
      node.source?.value === CLIENT && node.importKind !== "type" && node.exportKind !== "type";
    const whole = (node) => {
      if (isClient(node)) context.report({ node, messageId: "whole" });
    };
    return {
      ImportDeclaration(node) {
        if (!isClient(node)) return;
        for (const specifier of node.specifiers) {
          if (specifier.type !== "ImportSpecifier") {
            context.report({ node: specifier, messageId: "whole" });
            continue;
          }
          const { imported } = specifier;
          const name = imported.type === "Literal" ? imported.value : imported.name;
          if (specifier.importKind === "type" || !Object.hasOwn(kinds, name)) continue;
          const kind = kinds[name];
          for (const variable of context.sourceCode.getDeclaredVariables(specifier)) {
            // Not only calls: a function that is passed on is called elsewhere.
            for (const { identifier } of variable.references) {
              // `typeof listGroups` in a type.
              if (identifier.parent.type === "TSTypeQuery") continue;
              if (!PLACES[kind].includes(wrapper(identifier))) {
                context.report({ node: identifier, messageId: kind });
              }
            }
          }
        }
      },
      ImportExpression: whole,
      ExportNamedDeclaration: whole,
      ExportAllDeclaration: whole,
    };
  },
};
