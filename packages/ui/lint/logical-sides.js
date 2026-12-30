// Persian runs from right to left, and the whole page turns with it (LOC-3). A side
// that is named "left" stays where it was, so the parts and the pages say where a
// line starts and ends instead.

/** What each one is called when it turns along. */
const LOGICAL = {
  ml: "ms",
  mr: "me",
  pl: "ps",
  pr: "pe",
  "scroll-ml": "scroll-ms",
  "scroll-mr": "scroll-me",
  "scroll-pl": "scroll-ps",
  "scroll-pr": "scroll-pe",
  left: "start",
  right: "end",
  "text-left": "text-start",
  "text-right": "text-end",
  "float-left": "float-start",
  "float-right": "float-end",
  "border-l": "border-s",
  "border-r": "border-e",
  "rounded-l": "rounded-s",
  "rounded-r": "rounded-e",
  "rounded-tl": "rounded-ss",
  "rounded-tr": "rounded-se",
  "rounded-bl": "rounded-es",
  "rounded-br": "rounded-ee",
};
const NAMES = Object.keys(LOGICAL).sort((a, b) => b.length - a.length);
const VALUE = String.raw`(?:auto|px|full|\d[\d./]*|\[.+\]|\(.+\))`;
/** Those that stand alone, and those that need a value: "left" by itself is a word. */
const WORDS = NAMES.filter((name) => /^(text|float|border|rounded)-/.test(name));
const SIDE = new RegExp(
  `(?:^|:)!?-?(?:(${NAMES.join("|")})-${VALUE}|(${WORDS.join("|")})(?:-[a-z][\\w-]*)?)!?$`,
);
/** The middle is the middle from either side. */
const MIDDLE = /(?:^|:)left-1\/2$/;

export const logicalSides = {
  meta: {
    type: "problem",
    docs: { description: "require sides that turn with the direction of the page" },
    messages: {
      side: '"{{name}}" stays there in Persian, where the page runs from right to left: take {{instead}}-….',
    },
    schema: [],
  },
  create(context) {
    const check = (node, text) => {
      for (const name of text.split(/\s+/)) {
        const found = MIDDLE.test(name) ? null : SIDE.exec(name);
        const side = found?.[1] ?? found?.[2];
        if (side) {
          context.report({ node, messageId: "side", data: { name, instead: LOGICAL[side] } });
        }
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
