// The texts of a translation behind the stand-in API: what is answered or published is what the
// next request gets. The language is invented, and so is every word of it.
import type {
  AnswerAlikeRequest,
  AnswerTextFindingRequest,
  CompareSurahRequest,
  FindingDetails,
  SegmentView,
  SurahOfText,
  TextFindingView,
  TextVersionView,
} from "@qp/api-client";

import { id, listOf, type FakeAPI } from "~/lib/testing";
import { BOOK, WHEN, type World } from "~/lib/testing-catalog";

export const TEXT = id(71);
export const NEWER = id(72);

export const aText = (over: Partial<TextVersionView> = {}): TextVersionView => ({
  id: TEXT,
  edition_id: BOOK,
  edition_slug: "noor-2015",
  state: "draft",
  version: "1.0",
  released_at: "2026-03-01T00:00:00Z",
  retrieved_on: "2026-10-30",
  format: "quranenc_csv",
  about: { id: "noor_fr", version: "1.0", language: "fr", title: "Noor" },
  file_bytes: 1_200_000,
  file_sha256: "aa",
  has_mapping: false,
  findings: 0,
  open_findings: 0,
  surahs_to_compare: 0,
  problems: [],
  problem_count: 0,
  segment_count: 6236,
  sha256: "bb",
  passed_at: WHEN,
  checked_at: WHEN,
  reason: "",
  decided_by: null,
  decided_by_name: null,
  decided_at: null,
  created_by: id(90),
  created_by_name: "Cy",
  created_at: WHEN,
  ...over,
});

let count = 0;
export const aFinding = (
  kind: TextFindingView["kind"],
  details: Partial<FindingDetails>,
  over: Partial<TextFindingView> = {},
): TextFindingView => {
  const [first] = details.texts ?? [];
  return {
    id: id(800 + ++count),
    text_version_id: TEXT,
    kind,
    pattern: "",
    surah: first?.surah ?? null,
    ayah_from: first?.ayah ?? null,
    ayah_to: details.texts?.at(-1)?.ayah_to ?? null,
    answer: null as never,
    reason: "",
    answered_by: null,
    answered_by_name: null,
    answered_at: null,
    ...over,
    details: { answers: ["accept"], ...details },
  };
};

export const received = (ayah: number, raw: string, notes_raw = "", surah = 1) => ({
  surah,
  ayah,
  ayah_to: ayah,
  raw,
  notes_raw,
});

export const aSegment = (
  ayah: number,
  raw: string,
  over: Partial<SegmentView> = {},
): SegmentView => ({
  surah: 1,
  ayah_from: ayah,
  ayah_to: ayah,
  raw,
  notes_raw: "",
  runs: [{ k: "text", s: raw }],
  notes: [],
  spoken: raw,
  ...over,
});

export const aSurah = (surah: number, over: Partial<SurahOfText> = {}): SurahOfText => ({
  surah,
  ayah_count: 7,
  segment_count: 7,
  letters: 200,
  expected_letters: 210,
  stands_out: false,
  odd_ayahs: [],
  compare: [1, 4, 7],
  verdict: null,
  compared_with: "",
  compared_by: null,
  compared_by_name: null,
  compared_at: null,
  same_as: null,
  ...over,
});

/** What belongs to one text. */
export interface TextWorld {
  findings: TextFindingView[];
  segments: SegmentView[];
  surahs: SurahOfText[];
  made: boolean;
}
export const aTextWorld = (over: Partial<TextWorld> = {}): TextWorld => ({
  findings: [],
  segments: [],
  surahs: [],
  made: true,
  ...over,
});

const NAMES = ["Al-Fatihah", "Al-Baqarah", "Ali ʿImran"];
export const ARABIC_OF = (surah: number, ayah: number): string => `ٱلْآيَة ${surah}-${ayah}`;

export const refusal = (code: string, status = 409, errors: object[] = []): Response =>
  Response.json({ code, status, title: "", errors }, { status });

/** One request that changed something. */
export interface Sent {
  route: string;
  body: unknown;
}

/** Answers for one text out of `world` and `own`, and keeps what was sent in `sent`. */
export function serveText(
  api: FakeAPI,
  world: World,
  text: string,
  own: TextWorld,
  sent: Sent[] = [],
): Sent[] {
  const { routes } = api;
  const base = `/v1/admin/text-versions/${text}`;
  const version = (): TextVersionView => world.texts.find((one) => one.id === text)!;
  const recount = (): void => {
    version().findings = own.findings.length;
    version().open_findings = own.findings.filter((one) => one.answered_at === null).length;
    version().surahs_to_compare = own.surahs.filter((one) => one.verdict !== "same").length;
  };
  recount();
  const takes = (route: string, then: (body: never) => unknown): void => {
    routes[route] = async (req) => {
      const typed = await req.text();
      const body: unknown = typed ? JSON.parse(typed) : undefined;
      sent.push({ route, body });
      const answer = then(body as never);
      return answer instanceof Response ? answer : Response.json(answer ?? version());
    };
  };
  const answer = (one: TextFindingView, body: AnswerTextFindingRequest): void => {
    const { reason, ...said } = body;
    Object.assign(one, {
      answer: said,
      reason,
      answered_at: new Date().toISOString(),
      answered_by: "ada",
      answered_by_name: "Ada",
    });
    recount();
  };

  routes[`GET ${base}`] = () =>
    version() ? Response.json(version()) : Response.json({ code: "not_found" }, { status: 404 });
  routes[`GET ${base}/finding-counts`] = () => {
    const groups = new Map<
      string,
      { kind: string; pattern: string; count: number; open: number }
    >();
    for (const one of own.findings) {
      const key = `${one.kind} ${one.pattern}`;
      const group = groups.get(key) ?? { kind: one.kind, pattern: one.pattern, count: 0, open: 0 };
      group.count++;
      if (one.answered_at === null) group.open++;
      groups.set(key, group);
    }
    return Response.json({ items: [...groups.values()] });
  };
  routes[`GET ${base}/findings`] = (req) => {
    const query = new URL(req.url).searchParams;
    if (Array.from(query.get("pattern") ?? "").length > 400) return refusal("invalid", 422);
    const found = own.findings.filter(
      (one) =>
        (query.get("kind") ?? one.kind) === one.kind &&
        (query.get("pattern") ?? one.pattern) === one.pattern &&
        (query.get("surah") ?? String(one.surah)) === String(one.surah) &&
        (query.get("open") ?? String(one.answered_at === null)) ===
          String(one.answered_at === null),
    );
    const offset = Number(query.get("offset") ?? 0);
    const limit = Number(query.get("limit") ?? 50);
    return listOf(found.slice(offset, offset + limit), found.length, offset);
  };
  for (const one of own.findings) {
    takes(`POST /v1/admin/text-findings/${one.id}/answer`, (body: AnswerTextFindingRequest) => {
      if (version().state !== "checking") return refusal("wrong_state");
      answer(one, body);
      return one;
    });
  }
  takes(`POST ${base}/answers`, (body: AnswerAlikeRequest) => {
    const alike = own.findings.filter(
      (one) => one.kind === body.kind && one.pattern === body.pattern && one.answered_at === null,
    );
    if (alike.length !== body.count) return refusal("findings_changed");
    for (const one of alike) {
      answer(
        one,
        body.choice
          ? {
              answer: "read",
              choices: one.details.places!.map(() => body.choice!),
              reason: body.reason,
            }
          : { answer: "accept", reason: body.reason },
      );
    }
    return undefined;
  });
  takes(`POST ${base}/complete`, () => {
    if (version().open_findings > 0) return refusal("findings_open");
    Object.assign(version(), { state: "building" });
    return undefined;
  });
  routes[`GET ${base}/segments`] = (req) => {
    const surah = Number(new URL(req.url).searchParams.get("surah"));
    return Response.json({
      made: own.made,
      items: own.segments.filter((one) => one.surah === surah),
    });
  };
  routes[`GET ${base}/surahs`] = () => Response.json({ items: own.surahs });
  for (const one of own.surahs) {
    takes(`POST ${base}/surahs/${one.surah}/comparison`, (body: CompareSurahRequest) => {
      Object.assign(one, {
        verdict: body.verdict,
        compared_with: body.compared_with,
        compared_by: "ann",
        compared_by_name: "Ada",
        compared_at: new Date().toISOString(),
      });
      recount();
      if (body.verdict === "not_same") Object.assign(version(), { state: "refused" });
      return version();
    });
  }
  const moves = (to: string, state: TextVersionView["state"]): void =>
    takes(`POST ${base}/${to}`, (body: { reason?: string } | undefined) =>
      Object.assign(version(), {
        state,
        reason: body?.reason ?? "",
        decided_at: new Date().toISOString(),
        decided_by: "ada",
        decided_by_name: "Ada",
      }),
    );
  moves("publish", "published");
  moves("withdraw", "withdrawn");
  moves("refuse", "refused");
  return sent;
}

/** What everybody can read: the Surahs, and their Arabic. */
export function serveQuran(api: FakeAPI, surahs = NAMES.length, ayahs = 7): void {
  api.routes["GET /v1/surahs"] = () =>
    Response.json({
      items: Array.from({ length: surahs }, (_, n) => ({
        id: n + 1,
        name: NAMES[n] ?? `Surah ${n + 1}`,
        name_arabic: `سورة ${n + 1}`,
        meaning: "",
        meaning_reviewed: true,
        ayah_count: ayahs,
        bismillah: null,
        bismillah_prefix: false,
        revelation_order: n + 1,
        revelation_place: "mecca",
      })),
    });
  for (let surah = 1; surah <= surahs; surah++) {
    api.routes[`GET /v1/surahs/${surah}/ayahs`] = () =>
      Response.json({
        items: Array.from({ length: ayahs }, (_, n) => ({
          surah,
          number: n + 1,
          ordinal: n + 1,
          juz: 1,
          hizb: 1,
          hizb_quarter: 1,
          sajdah: null,
          text: ARABIC_OF(surah, n + 1),
        })),
      });
  }
}
