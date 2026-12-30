// The design is locked (docs/DESIGN.md): a screen puts parts together and has no
// colour, size, radius, shadow or motion of its own. Tailwind takes any value in
// brackets, and its numbers for times, so the look could come in there. How wide or
// high something is, and where it stands, is the business of the screen.

const LOOK =
  "text|bg|border(?:-[xytrblse])?|outline|ring|fill|stroke|decoration|accent|caret|from|via|to|divide|placeholder|rounded(?:-[a-z]{1,2})?|shadow|drop-shadow|font|leading|tracking|duration|delay|ease|animate|transition";
/** leading-normal is no own one: a line that can hold a name takes it (docs/DESIGN.md 3.5). */
const OWN = new RegExp(
  `(?:^|:)!?(?:(?:${LOOK})-(?:\\[.+\\]|\\(.+\\))(?:/\\S+)?|(?:duration|delay|leading|tracking)-(?!normal!?$)[a-z\\d][\\w.-]*)!?$`,
);
/** The same in a style attribute. A variable ("--progress") says how far something is, not how it looks. */
const STYLE =
  /^(?:color|background(?:-color|-image)?|border(?:-(?!collapse|spacing).+)?|outline(?:-.+)?|box-shadow|text-shadow|filter|font(?:-.+)?|line-height|letter-spacing|transition(?:-.+)?|animation(?:-.+)?|fill|stroke)$/;

/** "fontSize" and "font-size" are one. */
export const cssName = (name) => name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);

/** Calls `see` with the name and the value of each property in `style={{…}}` and `style="…"`. */
export function styleProperties(attribute, see) {
  if (attribute.name.name !== "style") return;
  const value = attribute.value;
  const text = value?.type === "Literal" ? value : value?.expression;
  if (text?.type === "Literal" && typeof text.value === "string") {
    for (const part of text.value.split(";")) {
      const [name = "", ...rest] = part.split(":");
      if (name.trim()) see(text, name.trim(), rest.join(":").trim());
    }
  }
  if (text?.type !== "ObjectExpression") return;
  for (const property of text.properties) {
    const key = property.key;
    if (property.type !== "Property" || property.computed) continue;
    const name = key.type === "Identifier" ? key.name : String(key.value);
    see(
      property,
      cssName(name),
      property.value.type === "Literal" ? property.value.value : undefined,
    );
  }
}

export const ownLook = {
  meta: {
    type: "problem",
    docs: { description: "keep colours, sizes and motion in the design system" },
    messages: {
      own: '"{{name}}" is a look of its own, and the design is locked: take what docs/DESIGN.md has for it. What is missing there comes into packages/ui first.',
    },
    schema: [],
  },
  create(context) {
    const report = (node, name) => context.report({ node, messageId: "own", data: { name } });
    const check = (node, text) => {
      for (const name of text.split(/\s+/)) if (OWN.test(name)) report(node, name);
    };
    return {
      Literal(node) {
        if (typeof node.value === "string") check(node, node.value);
      },
      TemplateElement(node) {
        check(node, node.value.raw);
      },
      JSXAttribute(node) {
        styleProperties(node, (at, name) => {
          if (STYLE.test(name)) report(at, name);
        });
      },
    };
  },
};
