// Text a person reads belongs in the message dictionary (D79). This rejects it
// where it would otherwise be written: in markup, in the attributes that are
// read out or shown, in the properties that name a thing on screen, and in the
// calls that put a message in front of someone. A constant is followed to its
// value, and into the object or list it holds, within one file; text that
// arrives some other way is for the reviewer to notice.

const LETTER = /\p{L}/u;

/** Shown whether a component takes them or an object holds them. */
const TEXT_PROPERTIES = new Set([
  "caption",
  "description",
  "header",
  "heading",
  "hint",
  "label",
  "legend",
  "message",
  "placeholder",
  "text",
  "title",
]);

const TEXT_ATTRIBUTES = new Set([
  ...TEXT_PROPERTIES,
  "alt",
  "aria-description",
  "aria-label",
  "aria-placeholder",
  "aria-roledescription",
  "aria-valuetext",
  "children",
  "fallback",
  "innerText",
  "page",
  "textContent",
]);

/** Where a button's text is its value. */
const BUTTON_INPUTS = new Set(["button", "reset", "submit"]);

const DIALOGS = new Set(["alert", "confirm", "prompt"]);
/** `toast("…")`, `showToast("…")`, `toast.success("…")`. */
const TOAST = /^(\w+T|t)oast$/;
const SHOWN_PROPERTIES = new Set(["innerText", "textContent", "title"]);

/**
 * The string literals an expression can evaluate to. It does not look into
 * calls or comparisons: `t("shell.signOut")` and `status === "active"` hold
 * strings that are never shown.
 */
function* literals(node, scope) {
  switch (node?.type) {
    case "Identifier": {
      const init = constant(node, scope);
      if (init) yield* literals(init, null);
      break;
    }
    case "MemberExpression":
      for (const value of members(node, scope)) yield* literals(value, null);
      break;
    case "Literal":
      if (typeof node.value === "string" && LETTER.test(node.value)) yield node;
      break;
    case "TemplateLiteral":
      if (node.quasis.some((q) => LETTER.test(q.value.cooked ?? ""))) yield node;
      for (const e of node.expressions) yield* literals(e, scope);
      break;
    case "ConditionalExpression":
      yield* literals(node.consequent, scope);
      yield* literals(node.alternate, scope);
      break;
    case "LogicalExpression":
      yield* literals(node.left, scope);
      yield* literals(node.right, scope);
      break;
    case "BinaryExpression":
      if (node.operator === "+") {
        yield* literals(node.left, scope);
        yield* literals(node.right, scope);
      }
      break;
    case "ArrayExpression":
      for (const e of node.elements) yield* literals(e, scope);
      break;
    case "ArrowFunctionExpression":
      if (node.body.type === "BlockStatement") {
        for (const s of node.body.body)
          if (s.type === "ReturnStatement") yield* literals(s.argument, scope);
      } else {
        yield* literals(node.body, scope);
      }
      break;
    case "TSAsExpression":
    case "TSNonNullExpression":
    case "TSSatisfiesExpression":
      yield* literals(node.expression, scope);
      break;
  }
}

const keyName = (key) => (key.type === "Identifier" ? key.name : String(key.value));

/** The value a name was declared with, when it is a const and cannot be anything else. */
function constant(node, scope) {
  for (let s = scope; s; s = s.upper) {
    const variable = s.set.get(node.name);
    if (!variable) continue;
    const [def] = variable.defs;
    const isConst = def?.type === "Variable" && def.parent.kind === "const";
    return isConst && def.node.id.type === "Identifier" ? def.node.init : null;
  }
  return null;
}

/** An expression without what TypeScript or Object.freeze wraps around it. */
function bare(node) {
  if (/^TS(As|NonNull|Satisfies)Expression$/.test(node?.type)) return bare(node.expression);
  if (node?.type === "CallExpression" && calleeName(node.callee) === "freeze") {
    return bare(node.arguments[0]);
  }
  return node;
}

/**
 * What `LABELS[status]` or `LABELS.active` can be, when LABELS is a constant
 * object or list. An index that is not written out can be any of them.
 */
function* members(node, scope) {
  const object = bare(node.object);
  const holders =
    object?.type === "Identifier"
      ? [constant(object, scope)]
      : object?.type === "MemberExpression"
        ? members(object, scope)
        : [];
  const wanted = !node.computed
    ? node.property.name
    : node.property.type === "Literal"
      ? String(node.property.value)
      : null;
  for (const holder of holders) {
    const held = bare(holder);
    if (held?.type === "ArrayExpression") yield* held.elements;
    if (held?.type !== "ObjectExpression") continue;
    for (const p of held.properties) {
      if (p.type !== "Property") continue;
      if (wanted === null || p.computed || keyName(p.key) === wanted) yield p.value;
    }
  }
}

/** The name a call is made by: `alert`, or `alert` of `window.alert`. */
const calleeName = (callee) =>
  callee.type === "Identifier"
    ? callee.name
    : callee.type === "MemberExpression" && !callee.computed
      ? callee.property.name
      : "";

export const noLiteralText = {
  meta: {
    type: "problem",
    docs: { description: "require user-facing text to come from the message dictionary" },
    messages: { literal: "Text a person reads goes through t() and the message dictionary (D79)." },
    schema: [],
  },
  create(context) {
    // One text can be shown in several places, and is wrong once.
    const reported = new Set();
    const reportAll = (node) => {
      if (!node) return;
      for (const literal of literals(node, context.sourceCode.getScope(node))) {
        if (reported.has(literal)) continue;
        reported.add(literal);
        context.report({ node: literal, messageId: "literal" });
      }
    };
    return {
      JSXText(node) {
        if (LETTER.test(node.value)) context.report({ node, messageId: "literal" });
      },
      JSXExpressionContainer(node) {
        if (node.parent.type !== "JSXAttribute") reportAll(node.expression);
      },
      JSXAttribute(node) {
        const name = node.name.type === "JSXIdentifier" ? node.name.name : "";
        const isButtonText =
          name === "value" &&
          node.parent.attributes.some(
            (a) => a.name?.name === "type" && BUTTON_INPUTS.has(a.value?.value),
          );
        if (!TEXT_ATTRIBUTES.has(name) && !isButtonText) return;
        reportAll(
          node.value?.type === "JSXExpressionContainer" ? node.value.expression : node.value,
        );
      },
      Property(node) {
        if (!node.computed && TEXT_PROPERTIES.has(keyName(node.key))) reportAll(node.value);
      },
      CallExpression(node) {
        const name = calleeName(node.callee);
        const toasts =
          TOAST.test(name) ||
          (node.callee.type === "MemberExpression" && TOAST.test(calleeName(node.callee.object)));
        if (DIALOGS.has(name) || toasts || /^set\w*(Error|Message|Notice)$/.test(name)) {
          for (const argument of node.arguments) reportAll(argument);
        }
      },
      AssignmentExpression({ left, right }) {
        if (left.type !== "MemberExpression" || left.computed) return;
        if (SHOWN_PROPERTIES.has(left.property.name)) reportAll(right);
      },
    };
  },
};
