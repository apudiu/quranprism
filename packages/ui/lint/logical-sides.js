// Persian runs from right to left, and the whole page turns with it (LOC-3). A side
// that is named "left" stays where it was, so the parts and the pages say where a
// line starts and ends instead.

import { styleProperties } from "./own-look.js";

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
/** What moves something along the line, but for the half that brings it to the middle, and for no way at all. */
const MOVES =
  /(?:^|:)!?-?translate(?:-x)?-(?!1\/2!?$|0!?$)(?!.*var\(--forward\))(?:full|\d.*|\[.+\]|\(.+\))!?$/;
/** Tailwind has no origin that turns. */
const ORIGIN = /(?:^|:)!?origin-(?:(?:top|bottom)-)?(?:left|right)!?$/;
/** The same in a style attribute: its name, or its value. */
const STYLE_NAME =
  /^(?:(?:margin|padding|border|scroll-margin|scroll-padding)-)?(?:left|right)(?:-(?:color|width|style))?$/;
const STYLE_VALUE = /^(?:text-align|float|clear)$/;
const styleInstead = (name) => {
  const turned = name.replace("left", "inline-start").replace("right", "inline-end");
  return /^inline/.test(turned) ? `inset-${turned}` : turned;
};

export const logicalSides = {
  meta: {
    type: "problem",
    docs: { description: "require sides that turn with the direction of the page" },
    messages: {
      side: '"{{name}}" stays there in Persian, where the page runs from right to left: take {{instead}}-….',
      style:
        '"{{name}}" stays there in Persian, where the page runs from right to left: take {{instead}}.',
      moves:
        '"{{name}}" goes the same way in Persian, where the line runs the other one: translate-x-[calc(… * var(--forward))].',
      origin: '"{{name}}" stays there in Persian: take origin-center, origin-top or origin-bottom.',
    },
    schema: [],
  },
  create(context) {
    const check = (node, text) => {
      for (const name of text.split(/\s+/)) {
        if (MOVES.test(name)) context.report({ node, messageId: "moves", data: { name } });
        if (ORIGIN.test(name)) context.report({ node, messageId: "origin", data: { name } });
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
      JSXAttribute(node) {
        styleProperties(node, (at, name, value) => {
          const isSide = /^(?:left|right)$/.test(value);
          if (STYLE_NAME.test(name) && !(name === "left" && value === "50%"))
            context.report({
              node: at,
              messageId: "style",
              data: { name, instead: styleInstead(name) },
            });
          else if (STYLE_VALUE.test(name) && isSide)
            context.report({
              node: at,
              messageId: "style",
              data: { name: `${name}: ${value}`, instead: value === "left" ? "start" : "end" },
            });
        });
      },
    };
  },
};
