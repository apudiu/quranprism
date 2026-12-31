// Shared UI package. All third-party UI is wrapped here; oxlint rejects it in an
// app. The parts are in groups: @qp/ui/foundation, /form, /overlay, /feedback.

export { createFormatters, type Formatters, type PluralForms } from "./i18n/format";
export { directionOf } from "./direction";
export { UiProvider, useText, useUi, type UiSettings } from "./provider";
export type { UiText } from "./text";
export { createTranslator, message, type MessageKey } from "./i18n/translate";

// cn joins conditional class fragments (Tailwind-style).
export function cn(...classes: Array<string | false | null | undefined>): string {
  return classes.filter(Boolean).join(" ");
}
