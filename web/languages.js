// The languages a project's board may be written in (MI-21): every language of ISO 639-1, by its
// English name as Intl names it, and a project's own if it is not one of them (pt-BR). Kept as
// BCP 47 tags (core/board.mjs, languageTag).
import { languageName, languageTag } from '../core/board.mjs';

const CODES =
  'aa ab ae af ak am an ar as av ay az ba be bg bi bm bn bo br bs ca ce ch co cr cs cu cv cy da de dv dz ee el en eo es et eu fa ff fi fj fo fr fy ga gd gl gn gu gv ha he hi ho hr ht hu hy hz ia id ie ig ii ik io is it iu ja jv ka kg ki kj kk kl km kn ko kr ks ku kv kw ky la lb lg li ln lo lt lu lv mg mh mi mk ml mn mr ms mt my na nb nd ne ng nl nn no nr nv ny oc oj om or os pa pi pl ps pt qu rm rn ro ru rw sa sc sd se sg si sk sl sm sn so sq sr ss st su sv sw ta te tg th ti tk tl tn to tr ts tt tw ty ug uk ur uz ve vi vo wa wo xh yi yo za zh zu'.split(' ');

/** The browser's language, as the new project dialog proposes it: its language without its region (el for el-GR), else English. */
export const browserLanguage = () => languageTag(String(globalThis.navigator?.language ?? '').split('-')[0]) ?? 'en';

/** The languages to pick from, by name, with `extra` (a project's own, the browser's) among them. */
export function languageOptions(...extra) {
  const tags = [...new Set([...CODES, ...extra.filter(Boolean)])];
  return tags.map((tag) => ({ value: tag, label: `${languageName(tag)} (${tag})` })).sort((a, b) => a.label.localeCompare(b.label));
}
