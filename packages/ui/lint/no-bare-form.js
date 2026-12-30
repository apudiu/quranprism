// A browser types back what was in a page's fields when it rebuilds the page,
// for whoever is signed in by then. Form and Field (packages/ui/src/form.tsx)
// tell it not to. A control outside a form has to say so itself.

const CONTROLS = new Set(["input", "select", "textarea"]);
/** They hold nothing a person typed. */
const BUTTONS = new Set(["button", "image", "reset", "submit"]);

export const noBareForm = {
  meta: {
    type: "problem",
    docs: { description: "require forms and fields the browser does not refill" },
    messages: {
      form: "Use Form from @qp/ui/form: a bare form can show one company's unsaved text to the next.",
      control:
        'Use Field from @qp/ui/form, or outside a form set autocomplete="off": the browser refills it, whoever is signed in by then.',
    },
    schema: [],
  },
  create(context) {
    return {
      JSXOpeningElement(node) {
        if (node.name.type !== "JSXIdentifier") return;
        const { name } = node.name;
        if (name === "form") context.report({ node, messageId: "form" });
        if (!CONTROLS.has(name)) return;
        const told = node.attributes.some(
          (a) =>
            // Field hands its attributes over in a spread.
            a.type === "JSXSpreadAttribute" ||
            a.name.name === "autocomplete" ||
            (name === "input" && a.name.name === "type" && BUTTONS.has(a.value?.value)),
        );
        if (!told) context.report({ node, messageId: "control" });
      },
    };
  },
};
