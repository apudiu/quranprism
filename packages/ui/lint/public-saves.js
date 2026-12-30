// withoutSession lets a save go out with nobody signed in, and past the check that
// the module may be changed. Only a page that opens without a session has a use
// for that; an app says in its own config which those are, and with `only` which
// files belong to them and to nobody else.

export const publicSaves = {
  meta: {
    type: "problem",
    docs: { description: "keep saves without a session to the pages that open without one" },
    messages: {
      signedIn:
        "withoutSession is for pages that open without a session. If this is one, name it in oxlint.config.ts.",
      theirs: "This belongs to a page that opens without a session, and saves without one.",
    },
    schema: [
      {
        type: "object",
        properties: { only: { type: "array", items: { type: "string" } } },
        additionalProperties: false,
      },
    ],
  },
  create(context) {
    const only = context.options[0]?.only ?? [];
    const check = (node, key) => {
      const name = key.type === "Literal" ? key.value : key.name;
      if (name === "withoutSession") context.report({ node, messageId: "signedIn" });
    };
    const checkSource = (node) => {
      const from = node.source?.type === "Literal" ? String(node.source.value) : "";
      if (only.some((folder) => `${from}/`.includes(`/${folder}/`))) {
        context.report({ node, messageId: "theirs" });
      }
    };
    return {
      Property: (node) => check(node, node.key),
      // Set later. To read it is no harm.
      "AssignmentExpression > MemberExpression.left": (node) => check(node, node.property),
      ImportDeclaration: checkSource,
      ImportExpression: checkSource,
      ExportNamedDeclaration: checkSource,
      ExportAllDeclaration: checkSource,
    };
  },
};
