// A test that a glob takes along is built into the app, and all of the test runner with it.

const isGlob = ({ type, object, property }) =>
  type === "MemberExpression" && object.type === "MetaProperty" && property.name === "glob";

/** "!**\/*.test.*", whatever stands before it. */
const LEAVES_TESTS_OUT = /^!.*\*\.test\.(?:\*|\{?[a-z,]+\}?)$/;

/** One that ends in a name of its own, "./messages.en.ts", or in a file that is no script. */
const TAKES_NO_TEST = /(?:\/[^/*{[]+|\.(?!(?:[cm]?[jt]sx?|\*|\{)$)\w+)$/;

export const noTestsInGlob = {
  meta: {
    type: "problem",
    docs: { description: "require a glob of the app to leave tests out" },
    messages: {
      tests: 'Leave the tests out: import.meta.glob(["…", "!/src/**/*.test.*"]).',
    },
    schema: [],
  },
  create(context) {
    return {
      CallExpression(node) {
        if (!isGlob(node.callee)) return;
        const [first] = node.arguments;
        const patterns = (first?.type === "ArrayExpression" ? first.elements : [first]).map(
          (one) => (typeof one?.value === "string" ? one.value : ""),
        );
        const taken = patterns.filter((one) => !one.startsWith("!"));
        if (taken.every((one) => TAKES_NO_TEST.test(one))) return;
        if (!patterns.some((one) => LEAVES_TESTS_OUT.test(one))) {
          context.report({ node, messageId: "tests" });
        }
      },
    };
  },
};
