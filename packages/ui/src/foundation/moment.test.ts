import { expect, it } from "vitest";

import { clocksDiffer, formatDate, formatTime, needsZone, zoneCity } from "./moment";

it.each([
  ["2026-12-05", {}, "5 Dec 2026"],
  ["2026-09-01", {}, "1 Sept 2026"],
  ["2026-12-05", { weekday: true }, "Sat 5 Dec"],
  // A calendar date is the same day in every zone.
  ["2026-12-05", { zone: "Pacific/Kiritimati" }, "5 Dec 2026"],
  ["2026-12-05", { zone: "Pacific/Pago_Pago" }, "5 Dec 2026"],
  // A moment is not.
  ["2026-12-04T19:00:00Z", { zone: "Asia/Dhaka" }, "5 Dec 2026"],
  ["2026-12-04T19:00:00Z", { zone: "Europe/London" }, "4 Dec 2026"],
  ["soon", {}, "soon"],
])("the date %s %o is %s", (value, options, text) => {
  expect(formatDate(value, "en-GB", options)).toBe(text);
});

it("shows a time as the clock there did", () => {
  expect(formatTime("2026-12-05T03:21:00Z", "en-GB", "Asia/Dhaka")).toMatch(/^9:21\sam$/);
  expect(formatTime("2026-12-05T18:05:00Z", "en-GB", "Asia/Dhaka")).toMatch(/^12:05\sam$/);
});

it("writes a time as its language does (LOC-10)", () => {
  const evening = "2026-12-05T18:05:00Z";
  expect(formatTime(evening, "fr", "Europe/Paris")).toBe("19:05");
  expect(formatTime(evening, "zh-Hans", "Asia/Shanghai")).toBe("2:05");
  expect(formatTime(evening, "fa", "Asia/Tehran")).toBe("۲۱:۳۵");
});

it("compares clocks, not names", () => {
  const winter = "2026-12-05T03:21:00Z";
  expect(clocksDiffer(winter, "Asia/Dhaka", "Asia/Dacca")).toBe(false);
  expect(clocksDiffer(winter, "Asia/Dhaka", "Europe/London")).toBe(true);
  expect(clocksDiffer(winter, "Europe/London", "Africa/Accra")).toBe(false);
  expect(clocksDiffer("2026-07-05T03:21:00Z", "Europe/London", "Africa/Accra")).toBe(true);
  expect(zoneCity("America/New_York")).toBe("New York");
});

it("knows which values depend on a zone", () => {
  expect([needsZone("2026-12-05"), needsZone("2026-12-05T03:21:00Z")]).toEqual([false, true]);
});
