// The board's search by words: the page's (GET /api/projects/<id>/search, the Spotlight) and the
// agents' (search with a column or a tag, MI-175). Every word must be there, whatever its case and accents:
// σημειωσεις finds Σημειώσεις, cafe finds café.

export const foldChar = (ch) => ch.normalize('NFD').replace(/\p{M}+/gu, '').toLowerCase().replace(/ς/g, 'σ');
export const fold = (s) => Array.from(String(s ?? ''), foldChar).join('');

// The longest query, and the most words in it, that the page's search takes.
export const QUERY_MAX = 200;
const WORDS_MAX = 12;
// The results of each kind that come back, the surest first, and the rest only counted.
export const KIND_MAX = 5;

/** A query's words, folded: none when it is too short to look for. */
export function queryWords(q) {
  const words = [...new Set(fold(String(q ?? '').slice(0, QUERY_MAX)).split(/\s+/).filter(Boolean))].slice(0, WORDS_MAX);
  return words.join('').length < 2 ? [] : words;
}

/** A text folded, and where in the original each folded character came from. */
export function folded(text) {
  const original = String(text ?? '');
  let out = '';
  const at = [];
  let i = 0;
  for (const ch of original) {
    const f = foldChar(ch);
    for (let n = 0; n < f.length; n += 1) at.push(i);
    out += f;
    i += ch.length;
  }
  at.push(original.length);
  return { original, folded: out, at };
}

/** Where the words are in `text`: [start, end) in the original, in order, overlaps merged. */
export function marks(text, words) {
  const { folded: f, at } = folded(text);
  const found = [];
  for (const word of words) {
    for (let from = f.indexOf(word); from >= 0; from = f.indexOf(word, from + word.length)) {
      found.push([at[from], at[from + word.length - 1] + 1]);
    }
  }
  found.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const merged = [];
  for (const [a, b] of found) {
    const last = merged.at(-1);
    if (last && a <= last[1]) last[1] = Math.max(last[1], b);
    else merged.push([a, b]);
  }
  // Each end on a whole character: a mark never splits a pair of UTF-16 units.
  return merged.map(([a, b]) => [a, Math.min(b + (/[\uD800-\uDBFF]/.test(text[b - 1] ?? '') ? 1 : 0), text.length)]);
}

// Markdown's marks that say nothing in a line of text: emphasis, code, headings, quotes, ticks.
const plain = (s) =>
  s
    .replace(/^\s{0,3}(#{1,6}|>+)\s+/gm, '')
    .replace(/^\s*[-*+]\s+\[[ xX]\]\s+/gm, '')
    .replace(/\*\*|__|`+/g, '')
    .replace(/\[([^\]\n]*)\]\([^)\s]*\)/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();

/**
 * The line of text around the first of the words in `text`, some 160 characters, as plain text,
 * with where the words are in it. null when none is there.
 */
export function snippet(text, words, { before = 50, after = 110 } = {}) {
  const { original, folded: f, at } = folded(text);
  const hits = words.map((w) => f.indexOf(w)).filter((i) => i >= 0);
  if (!hits.length) return null;
  const from = at[Math.min(...hits)];
  let start = Math.max(0, from - before);
  let end = Math.min(original.length, from + after);
  // Whole words at either end, when one is near.
  if (start > 0) {
    const space = original.slice(start, from).search(/\s/);
    if (space >= 0 && space < 20) start += space + 1;
  }
  if (end < original.length) {
    const space = original.slice(from, end).search(/\s\S*$/);
    if (space > 0 && end - (from + space) < 20) end = from + space;
  }
  const line = `${start > 0 ? '…' : ''}${plain(original.slice(start, end))}${end < original.length ? '…' : ''}`;
  return { text: line, marks: marks(line, words) };
}

/**
 * Whether an item holds every word: its title (with its key) and its texts (body, comments, …)
 * together. Gives back how sure it is (the words in its title count most), the title's marks
 * and the line around the first word in its texts; null when a word is missing.
 */
export function match({ key = '', title = '', texts = [] }, words) {
  const head = fold(`${key} ${title}`);
  const body = texts.map(fold);
  if (!words.every((w) => head.includes(w) || body.some((t) => t.includes(w)))) return null;
  const inTitle = words.filter((w) => head.includes(w)).length;
  const rest = words.filter((w) => !head.includes(w));
  // The line shows where the words outside the title are, or else the first text that has one.
  const wanted = rest.length ? rest : words;
  const where = texts.findIndex((_, i) => wanted.some((w) => body[i].includes(w)));
  return {
    score: inTitle / words.length + (inTitle === words.length ? 1 : 0),
    marks: marks(title, words),
    ...(where >= 0 ? { snippet: snippet(texts[where], words) } : {}),
  };
}

/**
 * The page's search over a project's items, by kind: `kinds` is { kind: [item] }, each item
 * { key, title, texts, out } in the order it is shown when equally sure, `out` what the page gets
 * of it. Gives back { kind: { total, items } } for the kinds with any, the surest first.
 */
export function searchItems(kinds, words, limit = KIND_MAX) {
  const groups = {};
  for (const [kind, items] of Object.entries(kinds)) {
    const found = [];
    for (const [i, item] of items.entries()) {
      const hit = match(item, words);
      if (hit) found.push({ i, score: hit.score, out: { ...item.out, marks: hit.marks, ...(hit.snippet ? { snippet: hit.snippet } : {}) } });
    }
    if (!found.length) continue;
    found.sort((a, b) => b.score - a.score || a.i - b.i);
    groups[kind] = { total: found.length, items: found.slice(0, limit).map((f) => f.out) };
  }
  return groups;
}
