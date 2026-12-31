// In the place of ~/server/stand-in in the build that the tests of failed pages use: until the pages
// ask the API themselves (C7), this one does it for them, by the way that they all will take.
import { request } from "../../../packages/api-client/src/request";

import type { Language } from "../src/lib/i18n/languages";
import type { Surah } from "../src/lib/surahs";

export const surahList = (language: Language): Promise<Surah[]> =>
  request(`/v1/surahs?lang=${language}`);
export const standIn = (): undefined => undefined;
