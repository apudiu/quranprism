import { expect, it } from "vitest";

import { webAddress } from "./web-address";

it.each([
  ["https://quranprism.example", "https://quranprism.example"],
  ["http://localhost:3002/", "http://localhost:3002"],
  ["https://example.org/listen//", "https://example.org/listen"],
])("takes %s", (given, address) => {
  expect(webAddress(given)).toBe(address);
});

it.each([
  [undefined],
  [""],
  ["/"],
  ["quranprism.example"],
  ["//quranprism.example"],
  ["mailto:a@b.example"],
])("refuses %s, which leads nowhere else", (given) => {
  expect(webAddress(given)).toBeUndefined();
});
