import { message } from "@qp/ui";

export const texts = {
  title: "Search",
  found: {
    one: message<{ count: string }>("{{ count }} Surah"),
    other: message<{ count: string }>("{{ count }} Surahs"),
  },
  nothing: "Nothing was found. Try a part of a name, a number, or an Ayah such as 2:255.",
};
