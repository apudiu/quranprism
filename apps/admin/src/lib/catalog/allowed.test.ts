// What may be used today: the answer that nobody may get wrong.
import { readFileSync, readdirSync } from "node:fs";

import { expect, it } from "vitest";

import { BOOK, SECOND, aBlock, aRecord, aSource } from "~/lib/testing-catalog";

import {
  allowedNow,
  blockedIn,
  dayBefore,
  isNowhere,
  lastDayOf,
  permissionStanding,
} from "./allowed";
import { COUNTRY_CODES } from "./countries";

const uses = (...of: Parameters<typeof allowedNow>): string[] => [...allowedNow(...of).keys()];
const nobody = { blocked: [] };

it.each(["not_yet", "ended", "replaced", "withdrawn"] as const)(
  "allows nothing by a permission that is %s",
  (status) => {
    expect(uses(aSource(), [aRecord({ status })], nobody)).toEqual([]);
  },
);

it.each([
  { state: "proposed" as const },
  { state: "refused" as const },
  { state: "withdrawn" as const },
  { purge_asked_at: "2026-11-02T04:44:14Z" },
])("allows nothing of a Source with %o, and says so of its permission (SRC-1)", (over) => {
  const source = aSource(over);
  expect(uses(source, [aRecord()], nobody)).toEqual([]);
  expect(permissionStanding(aRecord(), source)).toBe("held");
  expect(permissionStanding(aRecord({ status: "ended" }), source)).toBe("ended");
});

it("allows only the uses that a permission names", () => {
  expect(uses(aSource(), [aRecord({ uses: ["storage", "text_display"] })], nobody)).toEqual([
    "text_display",
    "storage",
  ]);
});

it("counts for an Edition only what names it, or the whole Source", () => {
  const some = aRecord({ whole_source: false, edition_ids: [BOOK] });
  expect(uses(aSource(), [some], { blocked: [], edition: BOOK })).toEqual(["text_display"]);
  expect(uses(aSource(), [some], { blocked: [], edition: SECOND })).toEqual([]);
  expect(uses(aSource(), [aRecord()], { blocked: [], edition: SECOND })).toEqual(["text_display"]);
});

it("takes no text from a permission that names reciters only", () => {
  const voices = aRecord({ whole_source: false, uses: ["text_display", "audio_hosting"] });
  expect(uses(aSource(), [voices], nobody)).toEqual(["audio_hosting"]);
});

it("takes the blocked countries out, of the Source and of the Edition (SRC-8)", () => {
  const blocks = [
    aBlock({ country: "FR" }),
    aBlock({ source_id: null, edition_id: BOOK, country: "BD" }),
    aBlock({ source_id: null, edition_id: SECOND, country: "DE" }),
  ];
  const blocked = blockedIn(blocks, { source: aSource().id, edition: BOOK });
  const [world] = allowedNow(aSource(), [aRecord()], { blocked }).get("text_display")!;
  expect(world!.where).toMatchObject({ isEverywhere: true, except: ["BD", "FR"] });
  const two = aRecord({ worldwide: false, countries: ["BD", "FR"] });
  const [nowhere] = allowedNow(aSource(), [two], { blocked }).get("text_display")!;
  expect(isNowhere(nowhere!.where)).toBe(true);
});

it("ends the day before the one that follows it begins, or on its own last day (S68)", () => {
  const next = aRecord({ id: SECOND, valid_from: "2027-03-01" });
  const older = aRecord({ followed_by_id: SECOND });
  expect(lastDayOf(older, [older, next])).toBe("2027-02-28");
  expect(lastDayOf({ ...older, valid_until: "2027-01-31" }, [older, next])).toBe("2027-01-31");
  expect(lastDayOf({ ...older, valid_until: "2028-01-31" }, [older, next])).toBe("2027-02-28");
  expect(lastDayOf(aRecord(), [])).toBeNull();
  expect(dayBefore("2028-03-01")).toBe("2028-02-29");
});

it("knows the same countries as the API", () => {
  const dir = "../api/migrations";
  const files = readdirSync(dir).map((name) => readFileSync(`${dir}/${name}`, "utf8"));
  const sql = files.find((one) => one.includes("FUNCTION country_codes"))!;
  const body = sql.slice(sql.indexOf("FUNCTION country_codes"));
  const codes = body.slice(body.indexOf("$$"), body.indexOf("$$;")).match(/\b[A-Z]{2}\b/g)!;
  expect([...COUNTRY_CODES].toSorted()).toEqual([...new Set(codes)].toSorted());
});
