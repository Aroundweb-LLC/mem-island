// Insights (MI-24): a project's figures for a period, from what Postgres keeps already: how its
// cards moved, its code reviews' findings and the changes of its memory, by the model that signed
// them where one did. The page compares two periods side by side, so that a change shows against a
// baseline (the memory open to agents, then kept from them). The page alone: MCP gives none of it,
// as its figures come from reviews' findings (MI-22).
import { HttpError } from '../core/board.mjs';

const DAY = /^\d{4}-\d{2}-\d{2}$/;
// A period is at most this many days.
export const PERIOD_MAX_DAYS = 3 * 366;

// A day of the calendar: 2026-02-30 is none.
const isDay = (d) => DAY.test(d ?? '') && !Number.isNaN(Date.parse(d)) && new Date(d).toISOString().slice(0, 10) === d;

/** A period from `FROM..TO`, two days both in it; a 400 for anything else. */
export function parsePeriod(text) {
  const [from, to, more] = String(text ?? '').split('..');
  if (more !== undefined || !isDay(from) || !isDay(to) || from > to || (Date.parse(to) - Date.parse(from)) / 864e5 >= PERIOD_MAX_DAYS) {
    throw new HttpError(400, 'bad_period');
  }
  return { from, to };
}

/** The middle of some numbers, to a tenth; null for none. */
export function median(values) {
  const sorted = values.filter((v) => typeof v === 'number' && Number.isFinite(v)).sort((a, b) => a - b);
  if (!sorted.length) return null;
  const mid = sorted.length >> 1;
  const m = sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  return Math.round(m * 10) / 10;
}

/** The mean of some numbers, to a tenth; null for none. */
export function mean(values) {
  return values.length ? Math.round((values.reduce((a, b) => a + b, 0) / values.length) * 10) / 10 : null;
}

const SEVERITIES = ['critical', 'high', 'medium', 'low'];

const dayOf = (ms) => new Date(ms).toISOString().slice(0, 10);

/**
 * A period cut into the stretches a sparkline draws (MI-54): a day each up to a month, a week each
 * up to four months, thirty days each past that; the last one ends with the period.
 */
export function stretches({ from, to }) {
  const start = Date.parse(from);
  const days = Math.round((Date.parse(to) - start) / 864e5) + 1;
  const size = days <= 31 ? 1 : days <= 120 ? 7 : 30;
  const out = [];
  for (let i = 0; i < days; i += size) out.push({ from: dayOf(start + i * 864e5), to: dayOf(start + Math.min(i + size, days) * 864e5 - 864e5) });
  return out;
}

const share = (part, whole) => (whole ? Math.round((part / whole) * 100) : null);

/**
 * A period's figures from its rows (cloud/store.mjs, insights): the cards done in it (`done`:
 * number, days from started to done) and who worked them (`workers`: card, harness, model); the
 * moves into Waiting and out of Done in it (`moves`: number, at, status, before, until); the reviews
 * recorded in it (`reviews`: number, harness, model), their findings (`findings`: review,
 * severity, state) and how many of those Jev linked to an earlier one (`repeated`); the
 * changes of the memory in it (`memory`: document, via); and of the cards done that an agent took
 * since MCP's calls are kept (`since`, 041_mcp_calls.sql), whether its session read the memory
 * first (`reads`: card, read_first, and whether it ran Mem-Island's hooks, hooks: MI-120) and the findings accepted in the reviews of each (`accepted`:
 * card, accepted).
 */
export function periodFigures(period, { done, workers, moves, reviews, findings, repeated, memory, since = null, reads = [], accepted = [], prefix = '' }, now = new Date()) {
  const waits = moves.filter((m) => m.status === 'waiting');
  const hours = (m) => ((m.until ?? now) - m.at) / 3_600_000;
  const count = (rows, test) => rows.filter(test).length;
  const models = new Map();
  const model = ({ harness, model: name }) => {
    const key = `${harness}\u0000${name}`;
    if (!models.has(key)) models.set(key, { harness, model: name, done: 0, days: [], reviews: 0, findings: 0, accepted: 0, rejected: 0 });
    return models.get(key);
  };
  const daysOf = new Map(done.map((c) => [c.number, c.days]));
  for (const w of workers) {
    if (!daysOf.has(w.card)) continue;
    const m = model(w);
    m.done += 1;
    m.days.push(daysOf.get(w.card));
  }
  for (const r of reviews) {
    const m = model(r);
    const its = findings.filter((f) => f.review === r.number);
    m.reviews += 1;
    m.findings += its.length;
    m.accepted += count(its, (f) => f.state === 'accepted');
    m.rejected += count(its, (f) => f.state === 'rejected');
  }
  // A card's session read the memory first if any of the agents that took it did.
  const took = new Map();
  for (const r of reads) took.set(r.card, took.get(r.card) || r.read_first);
  // And whether it ran Mem-Island's hooks (MI-120), which make a session read the memory before a change.
  const hooked = new Map();
  for (const r of reads) hooked.set(r.card, hooked.get(r.card) || Boolean(r.hooks));
  const acceptedOf = new Map(accepted.map((a) => [a.card, a.accepted]));
  const fared = (read) => {
    const cards = [...took].filter(([, first]) => first === read).map(([card]) => card);
    return { cards: cards.length, days: median(cards.map((c) => daysOf.get(c))), accepted: mean(cards.map((c) => acceptedOf.get(c) ?? 0)) };
  };
  const readFirst = fared(true);
  // The questions at the top of Insights (MI-54), each drawn over the period's stretches, and the
  // cards (or reviews, or documents) behind each of its figures. A row's `day` is when it fell.
  const key = (number) => `${prefix}-${number}`;
  const dayOfCard = new Map(done.map((c) => [c.number, c.day]));
  const reviewDay = new Map(reviews.map((r) => [r.number, r.day]));
  const within = (b) => (day) => day && day >= b.from && day <= b.to;
  const series = stretches(period).map((b) => {
    const inB = within(b);
    const doneIn = done.filter((c) => inB(c.day));
    const tookIn = [...took].filter(([card]) => inB(dayOfCard.get(card)));
    const reviewed = findings.filter((f) => inB(reviewDay.get(f.review)));
    return {
      from: b.from,
      to: b.to,
      reading: share(tookIn.filter(([, first]) => first).length, tookIn.length),
      speed: median(doneIn.map((c) => c.days)),
      waiting: median(waits.filter((m) => inB(m.day)).map(hours)),
      reviews: share(count(reviewed, (f) => f.state === 'accepted'), reviewed.length),
      memory: count(memory, (m) => inB(m.day)),
    };
  });
  const waited = new Map();
  for (const m of waits) waited.set(m.number, Math.max(waited.get(m.number) ?? 0, Math.round(hours(m) * 10) / 10));
  const behind = {
    reading: [...took].map(([card, first]) => ({ key: key(card), read: Boolean(first), days: daysOf.get(card) ?? null })),
    speed: done.map((c) => ({ key: key(c.number), days: c.days ?? null })),
    waiting: [...waited].map(([number, h]) => ({ key: key(number), hours: h })),
    reviews: reviews.map((r) => {
      const its = findings.filter((f) => f.review === r.number);
      return { review: r.number, findings: its.length, accepted: count(its, (f) => f.state === 'accepted') };
    }),
    memory: [...new Set(memory.map((m) => m.document))].map((document) => ({ document, changes: count(memory, (m) => m.document === document) })),
  };
  return {
    from: period.from,
    to: period.to,
    cards: {
      done: done.length,
      days: median(done.map((c) => c.days)),
      waited: new Set(waits.map((m) => m.number)).size,
      waitingHours: median(waits.map(hours)),
      reopened: count(moves, (m) => m.before === 'done' && m.status !== 'done'),
    },
    reviews: {
      reviews: reviews.length,
      findings: findings.length,
      ...Object.fromEntries(SEVERITIES.map((s) => [s, count(findings, (f) => f.severity === s)])),
      accepted: count(findings, (f) => f.state === 'accepted'),
      rejected: count(findings, (f) => f.state === 'rejected'),
      untriaged: count(findings, (f) => f.state === 'untriaged'),
      repeated,
    },
    memory: {
      changes: memory.length,
      agents: count(memory, (m) => m.via === 'mcp'),
      people: count(memory, (m) => m.via !== 'mcp'),
      documents: new Set(memory.map((m) => m.document)).size,
    },
    reads: {
      since: since ? new Date(since).toISOString() : null,
      took: took.size,
      share: took.size ? Math.round((readFirst.cards / took.size) * 100) : null,
      readFirst,
      notRead: fared(false),
      hooks: (() => {
        const withHooks = [...hooked].filter(([, h]) => h).map(([card]) => card);
        const without = [...took.keys()].filter((card) => !hooked.get(card));
        const readShare = (cards) => (cards.length ? Math.round((cards.filter((c) => took.get(c)).length / cards.length) * 100) : null);
        return { cards: withHooks.length, share: took.size ? Math.round((withHooks.length / took.size) * 100) : null, readWith: readShare(withHooks), readWithout: readShare(without) };
      })(),
    },
    series,
    behind,
    models: [...models.values()]
      .map(({ days, ...m }) => ({ ...m, days: median(days) }))
      .sort((a, b) => b.done + b.reviews - (a.done + a.reviews) || a.model.localeCompare(b.model)),
  };
}
