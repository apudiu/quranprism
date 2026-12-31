// A small catalog behind the stand-in API, for the tests of its pages: what is changed in it is
// what the next request gets. All names are invented.
import type {
  CountryBlockView,
  EditionView,
  LanguageView,
  PermissionRecordView,
  SourceView,
  TextVersionView,
  TranslatorView,
} from "@qp/api-client";

import { id, listOf, type FakeAPI } from "~/lib/testing";
import { aText } from "~/lib/testing-texts";

export const WHEN = "2026-11-02T04:44:14Z";
export const NOOR = id(1);
export const CEDAR = id(2);
export const LETTER = id(21);
export const FRENCH = id(31);
export const ARABIC = id(32);
export const LEA = id(41);
export const BOOK = id(51);
export const SECOND = id(52);

export const MAY_ALL = [
  "source:view",
  "source:create",
  "source:update",
  "source:purge",
  "translator:view",
  "translator:create",
  "translator:update",
  "translator:disable",
  "edition:publish",
  "edition:import_text",
  "language:view",
  "language:create",
  "language:update",
  "language:disable",
  "audit_log:view",
];

/** So many days from today, in UTC. */
export const inDays = (days: number): string =>
  new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);

const dated = { created_at: WHEN, updated_at: WHEN };

export const aSource = (over: Partial<SourceView> = {}): SourceView => ({
  ...dated,
  id: NOOR,
  slug: "noor-house",
  name: "Noor House",
  kind: "publisher",
  url: "https://noor.example",
  description: "We print translations.",
  state: "approved",
  criteria_met: ["recognised_publisher", "no_copy"],
  reason: "Asked them by letter.",
  decided_by: id(90),
  decided_by_name: "Cy",
  decided_at: WHEN,
  purge_asked_at: null,
  purged_at: null,
  ...over,
});

export const aRecord = (over: Partial<PermissionRecordView> = {}): PermissionRecordView => ({
  id: LETTER,
  source_id: NOOR,
  source_slug: "noor-house",
  created_at: WHEN,
  created_by: id(90),
  created_by_name: "Cy",
  uses: ["text_display"],
  whole_source: true,
  edition_ids: [],
  reciter_ids: [],
  worldwide: true,
  countries: [],
  valid_from: "2026-01-01",
  valid_until: null,
  days_left: null,
  ending: [],
  status: "in_force",
  follows_id: null,
  followed_by_id: null,
  credit: "© Noor House",
  update_duties: "",
  only_while_text_is_latest: false,
  document_name: "letter.pdf",
  document_type: "application/pdf",
  document_bytes: 120_000,
  document_sha256: "00",
  withdrawn_at: null,
  withdrawn_by: null,
  withdrawn_by_name: null,
  withdrawn_reason: "",
  ...over,
});

export const anEdition = (over: Partial<EditionView> = {}): EditionView => ({
  ...dated,
  id: BOOK,
  slug: "noor-2015",
  title: "Le Noble Coran",
  edition: "2nd edition",
  isbn: "",
  language: "fr",
  numbering: "standard",
  reviser: "",
  source_id: NOOR,
  source_name: "Noor House",
  source_slug: "noor-house",
  translator_id: LEA,
  translator_name: "Léa Martin",
  year: 2015,
  state: "draft",
  ...over,
});

export const aBlock = (over: Partial<CountryBlockView> = {}): CountryBlockView => ({
  id: id(61),
  source_id: NOOR,
  edition_id: null,
  reciter_id: null,
  country: "FR",
  reason: "A court order.",
  created_at: WHEN,
  created_by: id(90),
  created_by_name: "Cy",
  ...over,
});

export interface World {
  sources: SourceView[];
  records: PermissionRecordView[];
  editions: EditionView[];
  translators: TranslatorView[];
  languages: LanguageView[];
  blocks: CountryBlockView[];
  texts: TextVersionView[];
}

export const aWorld = (): World => ({
  sources: [
    aSource(),
    aSource({
      id: CEDAR,
      slug: "cedar",
      name: "Cedar Press",
      state: "proposed",
      criteria_met: [],
      reason: "",
      decided_at: null,
      decided_by: null,
      decided_by_name: null,
    }),
  ],
  records: [aRecord()],
  editions: [anEdition()],
  translators: [
    {
      ...dated,
      id: LEA,
      name: "Léa Martin",
      bio: "",
      language: "fr",
      language_id: FRENCH,
      is_disabled: false,
    },
  ],
  languages: [
    {
      ...dated,
      id: ARABIC,
      tag: "ar",
      name_english: "Arabic",
      name_native: "العربية",
      direction: "rtl",
      is_disabled: false,
    },
    {
      ...dated,
      id: FRENCH,
      tag: "fr",
      name_english: "French",
      name_native: "Français",
      direction: "ltr",
      is_disabled: false,
    },
  ],
  blocks: [],
  // An Edition cannot be published without one.
  texts: [aText({ state: "published" })],
});

/** Answers the reads of the catalog out of `world`. What a test adds later has a page as well. */
export function serve(api: FakeAPI, world: World): void {
  const { routes } = api;
  const asked = (req: Request) => {
    const query = new URL(req.url).searchParams;
    return (key: string, value: string | null): boolean => {
      const wanted = query.get(key);
      return wanted === null || wanted === value;
    };
  };
  const page = (req: Request, all: unknown[]): Response => {
    const query = new URL(req.url).searchParams;
    const offset = Number(query.get("offset") ?? 0);
    const limit = Number(query.get("limit") ?? 50);
    return listOf(all.slice(offset, offset + limit), all.length, offset);
  };
  routes["GET /v1/admin/sources"] = (req) => {
    const is = asked(req);
    const search = new URL(req.url).searchParams.get("search")?.toLowerCase() ?? "";
    return page(
      req,
      world.sources.filter(
        (one) => is("state", one.state) && one.name.toLowerCase().includes(search),
      ),
    );
  };
  routes["GET /v1/admin/permission-records"] = (req) => {
    const is = asked(req);
    const within = new URL(req.url).searchParams.get("ending_within");
    return page(
      req,
      world.records.filter(
        (one) =>
          is("source_id", one.source_id) &&
          is("status", one.status) &&
          (within === null || (one.days_left !== null && one.days_left <= Number(within))),
      ),
    );
  };
  routes["GET /v1/admin/editions"] = (req) => {
    const is = asked(req);
    return page(
      req,
      world.editions.filter(
        (one) =>
          is("source_id", one.source_id) &&
          is("translator_id", one.translator_id) &&
          is("state", one.state) &&
          is("language", one.language),
      ),
    );
  };
  routes["GET /v1/admin/translators"] = (req) => page(req, world.translators);
  routes["GET /v1/admin/languages"] = (req) => {
    const is = asked(req);
    return page(
      req,
      world.languages.filter((one) => is("disabled", String(one.is_disabled))),
    );
  };
  routes["GET /v1/admin/country-blocks"] = (req) => page(req, world.blocks);
  routes["GET /v1/admin/text-versions"] = (req) => {
    const is = asked(req);
    return page(
      req,
      world.texts.filter((one) => is("edition_id", one.edition_id) && is("state", one.state)),
    );
  };
  const each = (name: "sources" | "editions" | "translators", ids: string[]): void => {
    for (const one of ids) {
      routes[`GET /v1/admin/${name}/${one}`] = () => {
        const found = world[name].find((item) => item.id === one);
        return found ? Response.json(found) : Response.json({ code: "not_found" }, { status: 404 });
      };
    }
  };
  each("sources", [NOOR, CEDAR]);
  each("editions", [BOOK, SECOND]);
  each("translators", [LEA]);
}
