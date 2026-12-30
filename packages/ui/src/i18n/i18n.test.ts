import { describe, expect, it } from "vitest";

import { createFormatters, createTranslator, message } from "../index";

describe("createTranslator", () => {
  const t = createTranslator({
    shell: { signOut: "Sign out" },
    hello: { greeting: message<{ name: string }>("Hello {{ name }}, {{name}}!") },
  });

  it("looks a message up by its dotted key", () => {
    expect(t("shell.signOut")).toBe("Sign out");
  });

  it("fills placeholders with the value as it is", () => {
    expect(t("hello.greeting", { name: "$& Co" })).toBe("Hello $& Co, $& Co!");
  });
});

describe("createFormatters", () => {
  const dhaka = createFormatters("en-GB", "Asia/Dhaka");

  it("shows an instant in the given time zone", () => {
    expect(dhaka.dateTime("2026-01-31T19:30:00Z")).toBe("1 Feb 2026, 01:30");
  });

  it("does not move a calendar date across time zones", () => {
    expect(createFormatters("en-GB", "America/Los_Angeles").date("2026-01-31")).toBe("31 Jan 2026");
  });

  it("groups a number", () => {
    expect(dhaka.number(1234567.5)).toBe("1,234,567.5");
  });

  it("shows nothing for a value that is not there", () => {
    expect([dhaka.date(""), dhaka.date(null), dhaka.dateTime(null)]).toEqual(["", "", ""]);
    expect(dhaka.number(undefined)).toBe("");
    expect(dhaka.number(0)).toBe("0");
  });

  it("shows a value it cannot read as it came", () => {
    expect(dhaka.date("31/01/2026")).toBe("31/01/2026");
    expect(dhaka.dateTime("soon")).toBe("soon");
  });

  it("picks the form for a count", () => {
    const days = (n: number) => dhaka.plural(n, { one: `${n} day`, other: `${n} days` });
    expect([0, 1, 2].map(days)).toEqual(["0 days", "1 day", "2 days"]);
    expect(dhaka.plural(1, { other: "x" })).toBe("x");
  });
});
