// What may be used, for what, where and until when. The API says for each permission whether it is
// in force; that is not enough: nothing of a Source that is not approved may be used, and a
// blocked country is taken out of every permission (SRC-1, SRC-8).
import type { CountryBlockView, PermissionRecordView, SourceView } from "@qp/api-client";

export type Use = PermissionRecordView["uses"][number];

/** In the order in which they matter: the text first. */
export const USES: readonly Use[] = [
  "text_display",
  "recording",
  "audio_hosting",
  "storage",
  "audio_streaming",
];

type Standing = Pick<SourceView, "state" | "purge_asked_at" | "purged_at">;

export type SourceStanding = SourceView["state"] | "purging" | "purged";

/** Its state, and what is stronger than that: a deletion that was asked for is final. */
export const standingOf = (source: Standing): SourceStanding =>
  source.purged_at ? "purged" : source.purge_asked_at ? "purging" : source.state;

/** Why nothing of it may be used; undefined when its permissions count. */
export function barrierOf(source: Standing): Exclude<SourceStanding, "approved"> | undefined {
  const standing = standingOf(source);
  return standing === "approved" ? undefined : standing;
}

export type PermissionStanding = PermissionRecordView["status"] | "held";

/** The state of a permission as staff has to read it: one in force allows nothing of a Source that nobody approved. */
export const permissionStanding = (
  record: PermissionRecordView,
  source: Standing | undefined,
): PermissionStanding =>
  record.status === "in_force" && source !== undefined && barrierOf(source) !== undefined
    ? "held"
    : record.status;

/** The day before "2026-03-01". */
export function dayBefore(day: string): string {
  const at = new Date(`${day}T00:00:00Z`);
  at.setUTCDate(at.getUTCDate() - 1);
  return at.toISOString().slice(0, 10);
}

/**
 * The last day of a permission: its own, or the one before that which follows it begins, whichever
 * comes first (S68). null when it has none.
 */
export function lastDayOf(
  record: PermissionRecordView,
  all: readonly PermissionRecordView[],
): string | null {
  const next = all.find((one) => one.id === record.followed_by_id);
  const replaced = next ? dayBefore(next.valid_from) : null;
  if (replaced === null) return record.valid_until;
  return record.valid_until !== null && record.valid_until < replaced
    ? record.valid_until
    : replaced;
}

/** Where a permission counts, after the blocks. */
export interface Where {
  isEverywhere: boolean;
  /** The countries it is for; none when it is for the world. */
  countries: string[];
  /** What is taken out of the world. */
  except: string[];
}

export function whereOf(
  record: Pick<PermissionRecordView, "worldwide" | "countries">,
  blocked: readonly string[],
): Where {
  const out = [...new Set(blocked)].toSorted();
  return record.worldwide
    ? { isEverywhere: true, countries: [], except: out }
    : {
        isEverywhere: false,
        countries: record.countries.filter((country) => !out.includes(country)),
        except: [],
      };
}

export interface Grant {
  record: PermissionRecordView;
  where: Where;
  /** The last day it counts; null without an end. */
  until: string | null;
}

/** Of a text. A permission that names only Reciters is about their voices, and allows none of it. */
const OF_TEXT: ReadonlySet<Use> = new Set(["text_display", "recording"]);

const covers = (record: PermissionRecordView, use: Use, edition: string | undefined): boolean => {
  if (record.whole_source) return true;
  if (edition !== undefined) return record.edition_ids.includes(edition);
  return record.edition_ids.length > 0 || !OF_TEXT.has(use);
};

/**
 * What the publisher allows today, by its use. `about.edition` asks for one Edition only, with the
 * countries where that one is blocked as well. Nothing at all while the Source stands in the way.
 */
export function allowedNow(
  source: Standing,
  records: readonly PermissionRecordView[],
  about: { blocked: readonly string[]; edition?: string },
): Map<Use, Grant[]> {
  const found = new Map<Use, Grant[]>();
  if (barrierOf(source) !== undefined) return found;
  const inForce = records.filter((one) => one.status === "in_force");
  for (const use of USES) {
    const grants = inForce
      .filter((one) => one.uses.includes(use) && covers(one, use, about.edition))
      .map((record) => ({
        record,
        where: whereOf(record, about.blocked),
        until: lastDayOf(record, records),
      }));
    if (grants.length > 0) found.set(use, grants);
  }
  return found;
}

/** Whether a grant leaves no country. */
export const isNowhere = ({ isEverywhere, countries }: Where): boolean =>
  !isEverywhere && countries.length === 0;

/** The countries where a Source, or an Edition, is blocked by itself. */
export const blockedIn = (
  blocks: readonly CountryBlockView[],
  what: { source?: string; edition?: string },
): string[] =>
  blocks
    .filter(
      (one) =>
        (what.source !== undefined && one.source_id === what.source) ||
        (what.edition !== undefined && one.edition_id === what.edition),
    )
    .map((one) => one.country);
