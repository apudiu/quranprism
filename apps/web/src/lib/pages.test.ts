import { expect, it } from "vitest";

import { aboutPlaces, mainPlaces } from "~/lib/navigation";
import { isPage, linkTo } from "~/lib/pages";

it.each([
  ["/en", true],
  ["/zh-Hans/search", true],
  ["/de", false],
  ["/en/nothing", false],
  ["/", false],
  ["/search", false],
])("%s is a page: %s", (address, is) => expect(isPage(address)).toBe(is));

it("links to nothing that is not built", () => {
  expect(linkTo("/search")).toBe("/en/search");
  expect(linkTo("/nothing")).toBeUndefined();
  // The rest joins by itself, with its page.
  expect(mainPlaces().map((place) => place.path)).toEqual(expect.arrayContaining(["/", "/search"]));
  for (const place of [...mainPlaces(), ...aboutPlaces()]) {
    expect(linkTo(place.path), place.path).toBeDefined();
  }
});
