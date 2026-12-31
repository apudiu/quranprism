// Our own rules, as the plugin that oxlint loads.
import { apiCalls } from "./api-calls.js";
import { areaImports } from "./area-imports.js";
import { formRecord } from "./form-record.js";
import { logicalSides } from "./logical-sides.js";
import { noBareForm } from "./no-bare-form.js";
import { noBareNote } from "./no-bare-note.js";
import { noLiteralText } from "./no-literal-text.js";
import { noTestsInGlob } from "./no-tests-in-glob.js";
import { ownLook } from "./own-look.js";
import { spacingSteps } from "./spacing-steps.js";
import { uiImports } from "./ui-imports.js";

export default {
  meta: { name: "qp" },
  rules: {
    "api-calls": apiCalls,
    "area-imports": areaImports,
    "form-record": formRecord,
    "logical-sides": logicalSides,
    "no-bare-form": noBareForm,
    "no-bare-note": noBareNote,
    "no-literal-text": noLiteralText,
    "no-tests-in-glob": noTestsInGlob,
    "own-look": ownLook,
    "spacing-steps": spacingSteps,
    "ui-imports": uiImports,
  },
};
