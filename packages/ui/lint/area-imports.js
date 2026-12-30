// A folder of a module is one area, built and changed on its own (section 11 of
// the plan for the screens). It uses what the app shares and nothing of another
// area, so that two of them can be built at the same time and either can go.

const SHARED = /^~\/(lib|components|files|pickers|approvals)(\/|$)/;
const AREA = /src\/modules\/([^/]+)\/([^/]+)\/(.+)$/;

/** Where a relative import leads, from the folder of the file, as "a/b/c". */
function resolve(file, source) {
  const parts = file.split("/").slice(0, -1);
  for (const part of source.split("/")) {
    if (part === "..") parts.pop();
    else if (part !== ".") parts.push(part);
  }
  return parts.join("/");
}

export const areaImports = {
  meta: {
    type: "problem",
    docs: { description: "keep the areas of the modules apart" },
    messages: {
      foreign:
        "An area uses its own folder, ~/lib, ~/components, ~/files, ~/pickers, ~/approvals and @qp/*. To show something of another area, let that one fill a slot (src/lib/registry.ts).",
    },
    schema: [],
  },
  create(context) {
    const file = context.filename.replaceAll("\\", "/");
    const area = AREA.exec(file);
    if (!area) return {};
    const own = `src/modules/${area[1]}/${area[2]}/`;
    const isAllowed = (source) => {
      if (source.startsWith("~/modules/")) return `src/${source.slice(2)}`.startsWith(own);
      if (source.startsWith("~/")) return SHARED.test(source);
      if (source.startsWith(".")) return `${resolve(file, source)}/`.includes(own);
      return true;
    };
    const check = (node) => {
      const source = node.source?.value;
      if (typeof source === "string" && !isAllowed(source)) {
        context.report({ node, messageId: "foreign" });
      }
    };
    return {
      ImportDeclaration: check,
      ImportExpression: check,
      ExportNamedDeclaration: check,
      ExportAllDeclaration: check,
    };
  },
};
