import { afterEach, expect, test, vi } from "vitest";

import {
  addDays,
  addMonths,
  clampDay,
  dayOf,
  daysOf,
  isDay,
  moveMonths,
  weekEnd,
  weekStart,
  weekdayOf,
  weeksOf,
  monthsBetween,
} from "./days";
import { monthName, monthNames } from "./names";

afterEach(() => void vi.unstubAllEnvs());

test.each([
  ["UTC", 0],
  ["Asia/Dhaka", 6],
  ["America/Los_Angeles", 16],
  ["Pacific/Kiritimati", 14],
])("a day is the same day in %s", async (zone, midnight) => {
  vi.stubEnv("TZ", zone);
  // It keeps its formats, and those of another test were made in another zone.
  vi.resetModules();
  const { fullDay, monthName, weekdayName } = await import("./names");
  // The zone is really another one.
  expect(new Date("2026-01-01T00:00:00Z").getHours()).toBe(midnight);
  expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
  // Nights in which clocks change.
  expect(addDays("2026-03-28", 2)).toBe("2026-03-30");
  expect(addDays("2026-10-26", -2)).toBe("2026-10-24");
  expect(weekdayOf("2026-12-23")).toBe(3);
  expect(fullDay("2026-12-23", "en-GB")).toBe("Wednesday 23 December 2026");
  expect(monthName("2026-12", "en-GB")).toBe("December 2026");
  expect(weekdayName("2026-12-23", "en-GB", "short")).toBe("Wed");
});

test("only days that exist are days", () => {
  expect(isDay("2028-02-29")).toBe(true);
  for (const wrong of ["2026-02-29", "2026-13-01", "2026-00-10", "2026-1-1", "", null, "today"]) {
    expect(isDay(wrong), String(wrong)).toBe(false);
  }
  expect(dayOf(1900, 2, 29)).toBeUndefined();
  expect(dayOf(2000, 2, 29)).toBe("2000-02-29");
});

test("months are counted over the turn of the year, and end where they end", () => {
  expect(addMonths("2026-12", 1)).toBe("2027-01");
  expect(addMonths("2026-01", -1)).toBe("2025-12");
  expect(addMonths("2026-05", -17)).toBe("2024-12");
  expect(moveMonths("2026-01-31", 1)).toBe("2026-02-28");
  expect(moveMonths("2028-02-29", 12)).toBe("2029-02-28");
  expect(daysOf("2026-02")).toHaveLength(28);
  expect(monthsBetween("2026-11", "2027-02")).toBe(3);
  expect(monthsBetween("2027-02", "2026-11")).toBe(-3);
});

test("a month is shown in whole weeks from Sunday to Saturday", () => {
  const weeks = weeksOf("2026-12");
  expect(weeks).toHaveLength(5);
  expect(weeks[0]?.[0]).toBe("2026-11-29");
  expect(weeks.at(-1)?.at(-1)).toBe("2027-01-02");
  // Starts on a Sunday and has 28 days: four weeks and nothing around them.
  expect(weeksOf("2026-02")).toHaveLength(4);
  expect(weekStart("2026-12-23")).toBe("2026-12-20");
  expect(weekEnd("2026-12-26")).toBe("2026-12-26");
});

test("a month has the name of our calendar in every language", () => {
  // Persian counts in another calendar by itself, whose months begin on other days.
  expect(monthName("2026-12", "fa")).toBe("دسامبر ۲۰۲۶");
  expect(monthNames("fa", "long")[0]).toBe("ژانویه");
});

test("a day outside the limits becomes the nearest one inside", () => {
  expect(clampDay("2026-01-01", "2026-02-01")).toBe("2026-02-01");
  expect(clampDay("2026-05-01", "2026-02-01", "2026-03-31")).toBe("2026-03-31");
  expect(clampDay("2026-03-01", "2026-02-01", "2026-03-31")).toBe("2026-03-01");
});
