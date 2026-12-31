import { message } from "@qp/ui";

export const words = {
  place: message<{ name: string }>("Place {{ name }}"),
  here: "here",
  // What nobody sees. Another one is shown by its number.
  unseen: {
    "U+0009": "tab",
    "U+000A": "line end",
    "U+000D": "carriage return",
    "U+0020": "blank",
    "U+00A0": "no-break blank",
    "U+00AD": "soft hyphen",
    "U+061C": "Arabic letter mark",
    "U+200B": "zero-width blank",
    "U+200C": "zero-width non-joiner",
    "U+200D": "zero-width joiner",
    "U+200E": "left-to-right mark",
    "U+200F": "right-to-left mark",
    "U+202A": "start of left-to-right",
    "U+202B": "start of right-to-left",
    "U+202C": "end of direction",
    "U+202D": "forced left-to-right",
    "U+202E": "forced right-to-left",
    "U+2060": "word joiner",
    "U+2066": "start of left-to-right",
    "U+2067": "start of right-to-left",
    "U+2068": "start of own direction",
    "U+2069": "end of direction",
    "U+3000": "wide blank",
    "U+FEFF": "byte order mark",
    "U+FFFD": "broken character",
  },
};
