// Form starts afresh when its record changes, so that nothing typed, said or
// sent for one person reaches the next (packages/ui/src/form.tsx). The type asks
// for the loaded record; these are the ways around it that still compile.

const FORMS = new Set(["Form", "ReasonDialog"]);
const SENDS = new Set(["onSubmit", "onReason"]);

const isCallOf = (node, name) =>
  node?.type === "CallExpression" && node.callee.type === "Identifier" && node.callee.name === name;

/** The first name in a.b.c. */
function rootOf(node) {
  let at = node;
  while (at?.type === "MemberExpression" || at?.type === "ChainExpression") {
    at = at.type === "ChainExpression" ? at.expression : at.object;
  }
  return at?.type === "Identifier" ? at.name : undefined;
}

/** Calls `visit` for a node and all below it; false leaves out what is below. */
function walk(node, keys, visit) {
  if (visit(node) === false) return;
  for (const key of keys[node.type] ?? []) {
    for (const child of [node[key]].flat()) if (child?.type) walk(child, keys, visit);
  }
}

export const formRecord = {
  meta: {
    type: "problem",
    docs: { description: "require a form to be given the record as it was loaded" },
    messages: {
      constant:
        'This component can be shown for another record without starting anew. Name what the new thing is for: newRecord("reciter", translator.data?.id).',
      made: "Give the record itself, person.data. The address changes before the record is there, and an object made here hides that.",
      address:
        "The page may show another record than this form by now. onSubmit is given the record it was opened for: take its id.",
    },
    schema: [],
  },
  create(context) {
    const { visitorKeys } = context.sourceCode;
    return {
      JSXAttribute(node) {
        const isSending = SENDS.has(node.name.name);
        if ((!isSending && node.name.name !== "record") || !FORMS.has(node.parent.name.name))
          return;
        const value =
          node.value?.type === "JSXExpressionContainer" ? node.value.expression : node.value;
        if (!value) return;

        const component = context.sourceCode
          .getAncestors(node)
          .find((a) => /Function/.test(a.type));
        const params = new Set();
        /** Functions of this component, by their name. */
        const helpers = new Map();
        let knowsAnother = false;
        if (component) {
          walk(component, visitorKeys, (n) => {
            if (n.type === "VariableDeclarator" && isCallOf(n.init, "useParams")) {
              knowsAnother = true;
              if (n.id.type === "Identifier") params.add(n.id.name);
            }
            if (n.type === "VariableDeclarator" && /Function/.test(n.init?.type ?? "")) {
              helpers.set(n.id.name, n.init);
            } else if (n.type === "FunctionDeclaration" && n.id) helpers.set(n.id.name, n);
            const last = n.type === "MemberExpression" && !n.computed && n.property.name;
            if (last && /^id$|Id$/.test(last) && rootOf(n) === "props") knowsAnother = true;
          });
        }

        if (isSending) {
          // A form for something new starts afresh when what it is for changes.
          const { attributes } = node.parent;
          const record = attributes.find((a) => a.name?.name === "record")?.value?.expression;
          const { sourceCode } = context;
          const about = isCallOf(record, "newRecord")
            ? record.arguments.map((a) => sourceCode.getText(a))
            : [];
          const seen = new Set();
          const look = (n) => {
            if (n.type === "Identifier" && helpers.has(n.name) && !seen.has(n.name)) {
              seen.add(n.name);
              walk(helpers.get(n.name).body, visitorKeys, look);
              return;
            }
            if (n.type !== "MemberExpression") return;
            const isPropsId =
              rootOf(n) === "props" && !n.computed && /^id$|Id$/.test(n.property.name);
            if (!params.has(rootOf(n)) && !(isPropsId && !about.includes(sourceCode.getText(n))))
              return;
            context.report({ node, messageId: "address" });
            return false;
          };
          walk(value, visitorKeys, look);
          return;
        }

        walk(value, visitorKeys, (n) => {
          if (n.type === "ObjectExpression" || (n.type === "Identifier" && params.has(n.name))) {
            context.report({ node, messageId: "made" });
            return false;
          }
          if (!isCallOf(n, "newRecord")) return;
          if (knowsAnother && n.arguments.length < 2)
            context.report({ node, messageId: "constant" });
          return false;
        });
      },
    };
  },
};
