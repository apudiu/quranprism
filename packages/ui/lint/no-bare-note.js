// What somebody has to know or do looks the same everywhere, and has an icon for whoever
// does not see the colours: that is Note of the kit (docs/DESIGN.md, Messages).

const LINE = /(?:^|\s)(?:[\w:-]+:)?border-[ls](?:-\d+)?(?=\s|$)/;
const COLOUR = /(?:^|\s)(?:[\w:-]+:)?border(?:-[ls])?-(?:brand|attn|danger)(?=\s|$)/;

export const noBareNote = {
  meta: {
    type: "problem",
    docs: { description: "require Note for what stands beside a coloured line" },
    messages: {
      note: "Take Note from @qp/ui/feedback: a line alone says it by its colour only (docs/DESIGN.md, Messages).",
    },
    schema: [],
  },
  create(context) {
    const check = (node, text) => {
      if (LINE.test(text) && COLOUR.test(text)) context.report({ node, messageId: "note" });
    };
    return {
      Literal(node) {
        if (typeof node.value === "string") check(node, node.value);
      },
      TemplateElement(node) {
        check(node, node.value.raw);
      },
    };
  },
};
