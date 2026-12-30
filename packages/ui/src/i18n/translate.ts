import {
  flatten,
  template,
  translator,
  type BaseRecordDict,
  type TemplateResolver,
  type Translator,
} from "@solid-primitives/i18n";

/**
 * Declares a message with `{{ name }}` placeholders, so that leaving one out at
 * the call site is a type error.
 */
export const message = template;

/**
 * The dotted keys of a dictionary that lead to text. Not the library's Flatten,
 * which gives up on the whole dictionary when one part of it is still empty.
 */
export type MessageKey<D> = {
  [K in keyof D & string]: D[K] extends string
    ? K
    : D[K] extends object
      ? `${K}.${MessageKey<D[K]>}`
      : never;
}[keyof D & string];

/** The message a key leads to, with its placeholders. */
type MessageAt<D, K extends string> = K extends keyof D
  ? D[K]
  : K extends `${infer Part}.${infer Rest}`
    ? Part extends keyof D
      ? MessageAt<D[Part], Rest>
      : never
    : never;

type Messages<D> = { [K in MessageKey<D>]: MessageAt<D, K> };

// The library's own resolver passes values to String.replace as the
// replacement pattern, where "$&" and "$$" have meaning. Ours are what people typed.
const resolve = ((text: string, args?: Record<string, unknown>) =>
  args
    ? text.replace(/{{\s*(\w+)\s*}}/g, (all, name: string) =>
        name in args ? String(args[name]) : all,
      )
    : text) as TemplateResolver;

/**
 * The lookup an app uses for every piece of text it shows. English is
 * the only language today; a second one replaces the dictionary here and no
 * screen changes.
 */
export function createTranslator<D extends BaseRecordDict>(dictionary: D): Translator<Messages<D>> {
  const flat = flatten(dictionary) as unknown as Messages<D>;
  return translator(() => flat, resolve);
}
