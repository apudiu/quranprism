// Third-party UI is wrapped in packages/ui, where it gets the product's look,
// words and accessibility once. An icon is imported by its own path: the index
// of the package holds thousands, and in development each is a request.

const ICON_INDEX = new Set(["@lucide/solid", "@lucide/solid/icons"]);
const WRAPPED = /^@(kobalte|lucide)\//;

export const uiImports = {
  meta: {
    type: "problem",
    docs: { description: "keep third-party UI inside packages/ui, and icons apart" },
    messages: {
      icon: "Import the icon by its own path, as packages/ui/src/icons.ts does: this loads all of them.",
      wrapped:
        "Use the part from @qp/ui (foundation, form, overlay, feedback, icons), or add one there.",
    },
    schema: [
      { type: "object", properties: { kit: { type: "boolean" } }, additionalProperties: false },
    ],
  },
  create(context) {
    const inKit = context.options[0]?.kit ?? false;
    const check = (node) => {
      const source = node.source?.value;
      if (typeof source !== "string" || !WRAPPED.test(source)) return;
      if (!inKit) context.report({ node, messageId: "wrapped" });
      else if (ICON_INDEX.has(source)) context.report({ node, messageId: "icon" });
    };
    return {
      ImportDeclaration: check,
      ImportExpression: check,
      ExportNamedDeclaration: check,
      ExportAllDeclaration: check,
    };
  },
};
