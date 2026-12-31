import { FileText } from "@qp/ui/icons";
import { lazy } from "solid-js";

import type { Area } from "~/lib/registry";

const VIEW = "translator:view";
const IMPORT = "edition:import_text";

/** The texts of the translations, from a file of a publisher to what listeners get (TRA-10 to TRA-15, ADM-17). */
export const texts: Area = {
  navItems: [
    {
      labelKey: "catalog.texts.title",
      hintKey: "catalog.texts.hint",
      href: "/texts",
      icon: FileText,
      group: "catalog",
      order: 3,
      phone: 7,
      anyOf: [VIEW],
    },
  ],
  routes: [
    { path: "/texts", component: lazy(() => import("./TextsPage")), anyOf: [VIEW] },
    {
      path: "/editions/:id/texts/new",
      component: lazy(() => import("./ImportPage")),
      anyOf: [IMPORT],
    },
    { path: "/texts/:id", component: lazy(() => import("./TextPage")), anyOf: [VIEW] },
    {
      path: "/texts/:id/questions",
      component: lazy(() => import("./QuestionsPage")),
      anyOf: [VIEW],
    },
    {
      path: "/texts/:id/questions/one",
      component: lazy(() => import("./QuestionPage")),
      anyOf: [VIEW],
    },
    {
      path: "/texts/:id/questions/together",
      component: lazy(() => import("./TogetherPage")),
      anyOf: [IMPORT],
    },
    { path: "/texts/:id/surahs", component: lazy(() => import("./SurahsPage")), anyOf: [VIEW] },
    {
      path: "/texts/:id/surahs/:surah",
      component: lazy(() => import("./SurahPage")),
      anyOf: [VIEW],
    },
    { path: "/texts/:id/changes", component: lazy(() => import("./ChangesPage")), anyOf: [VIEW] },
  ],
};
