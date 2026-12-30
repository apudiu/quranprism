// The space between things comes from one list, so that it is the same on every
// page: docs/DESIGN.md says which step goes where. Padding is not looked at, and
// a negative margin neither: that one takes back the padding of what it is on.

/** In Tailwind's steps of 4 px. 0.5, 1.5 and px are for the inside of small parts. */
const STEPS = new Set(["0", "px", "0.5", "1", "1.5", "2", "3", "4", "6", "8", "12"]);
/** A margin or a gap with a number or a size of its own, behind any variants. */
const SPACE = /(?:^|:)!?(?:m[trblxyse]?|gap(?:-[xy])?|space-[xy])-(\d[\d.]*|\[.+\]|\(.+\))!?$/;

export const spacingSteps = {
  meta: {
    type: "problem",
    docs: { description: "require margins and gaps from the list of steps" },
    messages: {
      step: '"{{name}}" is not a step for the space between things: take 1, 2, 3, 4, 6, 8 or 12 (docs/DESIGN.md, Spacing).',
    },
    schema: [],
  },
  create(context) {
    const check = (node, text) => {
      for (const name of text.split(/\s+/)) {
        const step = SPACE.exec(name)?.[1];
        if (step !== undefined && !STEPS.has(step))
          context.report({ node, messageId: "step", data: { name } });
      }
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
