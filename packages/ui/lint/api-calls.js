// A request to the API belongs to useApiQuery or useApiMutation. Made in a memo
// it runs on the server; made in an event handler it skips the guard against a
// double click and the check that the module may be changed. The revision that
// goes with a change is the one useApiMutation gives: the page may show another
// one than the form was filled from. So is the client, where a save goes out
// without a session: the one of the page has the token of whoever is signed in.
//
// A route that ends in /preview or /verify works something out and saves nothing:
// it is a POST because its question is a body, and a page may ask it like any read. As a
// save it would make every answer on the page old, and hold the forms.

const READS = new Set(["GET", "HEAD"]);
const WRITES = new Set(["DELETE", "OPTIONS", "PATCH", "POST", "PUT", "TRACE"]);

const nameOf = (key, computed) =>
  key.type === "Literal" ? String(key.value) : computed ? "" : key.name;

/** The queryFn or mutationFn a node is written in, whichever is nearest. */
function wrapping(node) {
  for (let n = node.parent; n; n = n.parent) {
    if (n.type !== "Property" || n.parent.type !== "ObjectExpression") continue;
    const name = nameOf(n.key, n.computed);
    if (name === "queryFn" || name === "mutationFn") return n;
  }
  return null;
}

function wrapper(node) {
  const found = wrapping(node);
  return found && nameOf(found.key, found.computed);
}

/** Whether a save without a session takes a client that its mutationFn was not given. */
function isOther(node, sourceCode) {
  const { parent, value } = wrapping(node);
  const isPublic = parent.properties.some(
    (p) => p.type === "Property" && nameOf(p.key, p.computed) === "withoutSession",
  );
  if (!isPublic) return false;
  // `api.POST`, `save.api.POST` or `const { POST } = api`.
  let from = node.type === "MemberExpression" ? node.object : node.parent.parent.init;
  while (from?.type === "MemberExpression") from = from.object;
  if (from?.type !== "Identifier") return false;
  for (let scope = sourceCode.getScope(node); scope; scope = scope.upper) {
    const found = scope.set.get(from.name);
    if (found) return !found.defs.some((d) => d.type === "Parameter" && d.node === value);
  }
  return true;
}

/** Routes that only ask, and have a body: what something would do, and whether something is right. */
const QUESTIONS = /\/(preview|verify)$/;

/** `api.POST("/…/preview", …)` in a queryFn: it changes nothing. */
function isQuestion(node) {
  const { parent } = node;
  const path =
    parent.type === "CallExpression" && parent.callee === node ? parent.arguments[0] : undefined;
  return (
    path?.type === "Literal" && QUESTIONS.test(String(path.value)) && wrapper(node) === "queryFn"
  );
}

export const apiCalls = {
  meta: {
    type: "problem",
    docs: { description: "require API requests to be made inside useApiQuery and useApiMutation" },
    messages: {
      read: "Read the API inside the queryFn of useApiQuery or useApiInfiniteQuery.",
      write: "Change something through the API inside the mutationFn of useApiMutation.",
      client:
        "Send it with the client that mutationFn is given: (body, { api }) => … Any other takes the token of whoever is signed in along.",
      revision:
        'Send the revision that mutationFn is given: (body, { ifMatch }) => … { header: { "If-Match": ifMatch } }.',
    },
    schema: [],
  },
  create(context) {
    const check = (node, method) => {
      if (READS.has(method) && wrapper(node) !== "queryFn") {
        context.report({ node, messageId: "read" });
      }
      if (!WRITES.has(method) || (method === "POST" && isQuestion(node))) return;
      if (wrapper(node) !== "mutationFn") context.report({ node, messageId: "write" });
      else if (isOther(node, context.sourceCode)) context.report({ node, messageId: "client" });
    };
    return {
      // Not only calls: a method taken out of the client is called elsewhere.
      MemberExpression(node) {
        check(node, nameOf(node.property, node.computed));
      },
      Property(node) {
        if (nameOf(node.key, node.computed).toLowerCase() !== "if-match") return;
        const { value } = node;
        const name = value.type === "MemberExpression" ? value.property.name : value.name;
        if (name !== "ifMatch") context.report({ node, messageId: "revision" });
      },
      ObjectPattern(node) {
        for (const p of node.properties) {
          if (p.type === "Property") check(p, nameOf(p.key, p.computed));
        }
      },
    };
  },
};
