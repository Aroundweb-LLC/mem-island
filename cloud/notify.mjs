// Notifications: what is new in a user's Inbox, by web push to the devices they turned it on
// for and, if they ask, by email; within minutes or once a day. The page keeps a user's
// settings and devices (as that user); the job (/internal/notify, every few minutes from the
// Worker's cron) reads each user's Inbox as them, pushes what is new, and sends the emails from
// their template (cloud/emails.mjs, MI-44). What it told of goes in app.notified.
import { HttpError } from '../core/board.mjs';
import { sendPush } from './webpush.mjs';

const CADENCES = ['soon', 'daily', 'off'];
const DEFAULTS = { push: true, email: false, cadence: 'soon', dailyHour: 9, timeZone: 'Europe/Athens' };
const B64U = /^[A-Za-z0-9_-]+$/;
// The push services browsers subscribe with (MI-165, CR-6 #2): an endpoint elsewhere is refused,
// so that the app never posts to an address a user chose, its own network's least of all. A host
// is one of these or under one that starts with a dot.
export const PUSH_HOSTS = ['fcm.googleapis.com', 'android.googleapis.com', '.push.services.mozilla.com', '.push.apple.com', '.notify.windows.com'];
// How long a push service has to answer: past it the device is left for the next time.
const PUSH_TIMEOUT_MS = 10_000;

/** Whether `endpoint` is a push service's address of `hosts`: https, its default port, no credentials. */
export function isPushEndpoint(endpoint, hosts = PUSH_HOSTS) {
  if (typeof endpoint !== 'string' || endpoint.length > 2000) return false;
  let url;
  try {
    url = new URL(endpoint);
  } catch {
    return false;
  }
  if (url.protocol !== 'https:' || url.port || url.username || url.password) return false;
  const host = url.hostname.toLowerCase();
  return hosts.some((h) => (h.startsWith('.') ? host.endsWith(h) && host.length > h.length : host === h));
}
// A device nothing reached for this long while news went out is marked so on the page (MI-136).
export const STALE_DAYS = 3;
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** The day and hour it is in a time zone: { day: 'YYYY-MM-DD', hour }. */
export function localTime(now, timeZone) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' })
      .formatToParts(now)
      .map((p) => [p.type, p.value]),
  );
  return { day: `${parts.year}-${parts.month}-${parts.day}`, hour: Number(parts.hour) };
}

/**
 * The lines of an Inbox a notification tells of, each with an id that stays the same while it
 * waits (and changes when there is something new on it), its words, and where it opens. The
 * user's own changes on the page, and the files for a vault (theirs, sealed from the command
 * line), are not news.
 */
export function inboxItems(inbox, names = new Map()) {
  const name = (project) => names.get(project) ?? project;
  const items = [];
  for (const d of inbox.decisions ?? []) {
    if (d.yours) continue;
    items.push({ id: `adr:${d.project}:${d.number}`, project: d.project, text: `${d.key} waits for your decision: ${d.title}`, path: `${d.project}/adrs/${d.number}` });
  }
  for (const r of inbox.triage ?? []) {
    items.push({ id: `review:${r.project}:${r.number}`, project: r.project, text: `${r.key}: ${plural(r.findings, 'finding')} to triage, ${r.title}`, path: `${r.project}/reviews/${r.number}` });
  }
  for (const c of inbox.questions ?? []) {
    items.push({ id: `question:${c.project}:${c.key}:${c.comment.at}`, project: c.project, text: `${c.key} ${c.title}: an agent asks, ${c.comment.body}`, path: cardPath(c) });
  }
  // A comment that mentions the user (MI-73), until they open its card.
  for (const m of inbox.mentions ?? []) {
    items.push({ id: `mention:${m.project}:${m.comment.id}`, project: m.project, text: `${m.key} ${m.title}: ${m.comment.author || 'someone'} mentions you, ${m.comment.body}`, path: cardPath(m) });
  }
  for (const c of inbox.waiting ?? []) {
    if (c.yours) continue;
    items.push({ id: `waiting:${c.project}:${c.key}`, project: c.project, text: `${c.key} ${c.title} ${c.waitingOnYou ? 'waits on you' : 'is in Waiting'}${c.comment ? `: ${c.comment.body}` : ''}`, path: cardPath(c) });
  }
  // A skill or a version proposed for the owners (ADR-9).
  for (const x of inbox.skills ?? []) {
    items.push({
      id: `skill:${x.project}:${x.id}`,
      project: x.project,
      text: `${x.new ? `A new skill ${x.name}` : `A version of the skill ${x.skill}`} proposed${x.agent ? ' by an agent' : ''}${x.note ? `: ${x.note}` : ''}`,
      path: `${x.project}/skills/proposals`,
    });
  }
  // One line a project while agents' cards wait in Proposed: news when the first one comes.
  for (const p of inbox.proposed ?? []) {
    items.push({ id: `proposed:${p.project}`, project: p.project, text: `${plural(p.cards, 'card')} proposed by agents, the latest ${p.latest.key} ${p.latest.title}`, path: p.project });
  }
  // One line a project while changes of its memory wait to be seen: news when the first one comes.
  for (const m of inbox.memory ?? []) {
    items.push({
      id: `memory:${m.project}`,
      project: m.project,
      text: `${plural(m.changes, 'change')} to the memory since you last looked, the latest to ${m.latest}`,
      path: `${m.project}/memory/changes`,
    });
  }
  // What the memory's assistant advises the owners (MI-23).
  for (const a of inbox.advice ?? []) {
    items.push({ id: `advice:${a.project}:${a.id}`, project: a.project, text: adviceLine(a), path: `${a.project}/dashboard` });
  }
  // A card whose work was merged, still open and held by nobody (MI-166).
  for (const c of inbox.merged ?? []) {
    items.push({ id: `merged:${c.project}:${c.key}:${c.at}`, project: c.project, text: `${c.key} ${c.title} was merged and is still ${c.status}: close it`, path: cardPath(c) });
  }
  for (const c of inbox.due ?? []) {
    items.push({ id: `due:${c.project}:${c.key}:${c.due}`, project: c.project, text: `${c.key} ${c.title} is due ${c.due}`, path: cardPath(c) });
  }
  return items.map((item) => ({ ...item, text: `${name(item.project)}: ${item.text}` }));
}

/** Where a line about one card opens: the card, at its address (MI-45). */
const cardPath = (c) => `${encodeURIComponent(c.project)}/cards/${encodeURIComponent(c.key)}`;

/** An advice of the memory's assistant in a line. */
function adviceLine(a) {
  const s = a.source ?? {};
  const doc = a.document?.name ?? 'a document';
  if (a.kind === 'stale') return `the memory's ${doc} may be out of date: ${s.key} ${s.title}`;
  if (a.kind === 'contradiction') return `the memory's ${doc} may contradict ${s.kind === 'adr' ? s.key : s.name}`;
  if (a.kind === 'repeat') return `the memory's ${doc} may repeat ${s.name}`;
  return `a decision in a comment on ${s.key}: ${s.excerpt}`;
}

/** A push message of new lines, and the values of the email that tells of them (its template, `digest`, MI-44). */
export function messages(items, appOrigin) {
  const one = items.length === 1;
  const title = one ? 'New for you' : `${items.length} new for you`;
  const url = `${appOrigin}/#${one ? items[0].path : `${items[0].project}/dashboard`}`;
  const push = { title, body: items.slice(0, 4).map((i) => i.text).join('\n') + (items.length > 4 ? `\n… and ${items.length - 4} more` : ''), url, tag: 'mem-island-inbox' };
  const email = {
    summary: one ? items[0].text : `${items.length} new for you`,
    title,
    items: items.map((i) => ({ text: i.text, url: `${appOrigin}/#${i.path}` })),
    dashboard: `${appOrigin}/#${items[0].project}/dashboard`,
    settings: `${appOrigin}/#${items[0].project}/account/notifications`,
  };
  return { push, email };
}

function settingsFromRow(row) {
  return row
    ? { push: row.push, email: row.email, cadence: row.cadence, dailyHour: row.daily_hour, timeZone: row.time_zone }
    : { ...DEFAULTS };
}

function settingsInput(input, current) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new HttpError(400, 'invalid_body');
  const next = { ...current };
  for (const field of ['push', 'email']) {
    if (field in input) {
      if (typeof input[field] !== 'boolean') throw new HttpError(400, 'invalid_notify');
      next[field] = input[field];
    }
  }
  if ('cadence' in input) {
    if (!CADENCES.includes(input.cadence)) throw new HttpError(400, 'invalid_notify');
    next.cadence = input.cadence;
  }
  if ('dailyHour' in input) {
    if (!Number.isInteger(input.dailyHour) || input.dailyHour < 0 || input.dailyHour > 23) throw new HttpError(400, 'invalid_notify');
    next.dailyHour = input.dailyHour;
  }
  if ('timeZone' in input) {
    try {
      new Intl.DateTimeFormat('en', { timeZone: input.timeZone });
    } catch {
      throw new HttpError(400, 'invalid_time_zone');
    }
    if (typeof input.timeZone !== 'string' || input.timeZone.length > 64) throw new HttpError(400, 'invalid_time_zone');
    next.timeZone = input.timeZone;
  }
  return next;
}

/**
 * `vapid` ({ publicKey, privateKey, subject }) turns web push on, `mailFrom` email, which goes
 * through `emails` (cloud/emails.mjs, MI-44); without them the page says so. `fetch` reaches the
 * push services.
 */
export function createNotify(db, { store, vapid = null, emails = null, mailFrom = '', appOrigin = '', fetch: send = fetch, pushHosts = PUSH_HOSTS, log = () => {} }) {
  const upsert = (c, s, primed = null) =>
    c.query(
      `insert into app.notify_settings (user_id, push, email, cadence, daily_hour, time_zone) values (app.uid(), $1, $2, $3, $4, $5)
       on conflict (user_id) do update set push = $1, email = $2, cadence = $3, daily_hour = $4, time_zone = $5, updated = now()${primed === false ? ', primed = false' : ''}`,
      [s.push, s.email, s.cadence, s.dailyHour, s.timeZone],
    );
  // A push is sent outside any transaction (MI-165, CR-6 #2): the devices are read, the push
  // services asked, each within PUSH_TIMEOUT_MS, and what they answered written back, each step
  // on its own connection, so that a slow service never holds one of the pool's few.
  const devicesOf = (c, userId) => c.query('select * from app.push_subscriptions where user_id = $1', [userId]).then((r) => r.rows);
  async function deliver(devices, payload) {
    const results = [];
    for (const device of devices) {
      // One subscribed before the push services were named, elsewhere: forgotten, never reached.
      if (!isPushEndpoint(device.endpoint, pushHosts)) {
        results.push({ id: device.id, gone: true });
        continue;
      }
      try {
        const result = await sendPush(device, JSON.stringify(payload), vapid, { fetch: send, timeout: PUSH_TIMEOUT_MS });
        if (!result.ok && !result.gone) log(`notify: push to ${new URL(device.endpoint).host} answered ${result.status}`);
        results.push({ id: device.id, ok: result.ok, gone: result.gone });
      } catch (err) {
        log(`notify: push failed: ${err.message}`);
      }
    }
    return results;
  }
  async function settle(c, results) {
    let sent = 0;
    for (const r of results) {
      if (r.gone) await c.query('delete from app.push_subscriptions where id = $1', [r.id]);
      else if (r.ok) {
        sent += 1;
        await c.query('update app.push_subscriptions set last_sent = now() where id = $1', [r.id]);
      }
    }
    return sent;
  }
  /**
   * Pushes `payload` to a user's devices, read through `within` (db.asOwner, or db.asUser as them).
   * What the push services answered is written as the owner, as the job does: the app's role reads,
   * adds and removes a user's devices, and never updates them (015_notifications.sql).
   */
  async function pushTo(within, userId, payload) {
    if (!vapid) return 0;
    const devices = await within((c) => devicesOf(c, userId));
    if (!devices.length) return 0;
    const results = await deliver(devices, payload);
    return db.asOwner((c) => settle(c, results));
  }

  // A person's notifications are their own, not the workspace's: a read-only workspace's members
  // still change them (cloud/db.mjs, `account`).
  const mine = (as) => ({ ...as, account: true });

  return {
    /** The user's settings, devices, and what the board can send. */
    async settings(as) {
      return db.asUser(mine(as), async (c) => {
        const { rows } = await c.query('select * from app.notify_settings where user_id = app.uid()');
        const { rows: devices } = await c.query('select id, label, created, last_sent from app.push_subscriptions where user_id = app.uid() order by created');
        const { rows: me } = await c.query('select email from app.users where id = app.uid()');
        // When it last told the user of something: a device whose last delivery (or, never
        // reached, its coming) is days before that missed it (MI-136).
        const { rows: news } = await c.query('select max(at) as at from app.notified where user_id = app.uid()');
        const lastNews = news[0]?.at ?? null;
        const settings = settingsFromRow(rows[0]);
        const missed = (d) => Boolean(vapid && settings.push && settings.cadence !== 'off' && lastNews && lastNews - (d.last_sent ?? d.created) > STALE_DAYS * 86_400_000);
        return {
          settings,
          devices: devices.map((d) => ({ id: d.id, label: d.label, created: d.created.toISOString(), lastSent: d.last_sent?.toISOString() ?? null, stale: missed(d) })),
          push: vapid ? { publicKey: vapid.publicKey } : null,
          email: mailFrom ? { to: me[0]?.email ?? '' } : null,
        };
      });
    },

    async saveSettings(as, input) {
      return db.asUser(mine(as), async (c) => {
        const { rows } = await c.query('select * from app.notify_settings where user_id = app.uid()');
        const next = settingsInput(input, settingsFromRow(rows[0]));
        // Turned on again, it starts from the Inbox as it is: what waits already is not news.
        const turnedOn = rows[0]?.cadence === 'off' && next.cadence !== 'off';
        await upsert(c, next, turnedOn ? false : null);
        return next;
      });
    },

    /** A device's subscription ({ endpoint, keys: { p256dh, auth }, label }). */
    async subscribe(as, input) {
      const endpoint = input?.endpoint;
      const { p256dh, auth } = input?.keys ?? {};
      if (!isPushEndpoint(endpoint, pushHosts)) throw new HttpError(400, 'invalid_subscription');
      if (typeof p256dh !== 'string' || !B64U.test(p256dh) || Buffer.from(p256dh, 'base64url').length !== 65) throw new HttpError(400, 'invalid_subscription');
      if (typeof auth !== 'string' || !B64U.test(auth) || Buffer.from(auth, 'base64url').length !== 16) throw new HttpError(400, 'invalid_subscription');
      const label = typeof input.label === 'string' ? input.label.replace(/\s+/g, ' ').trim().slice(0, 120) : '';
      return db.asUser(mine(as), async (c) => {
        // The same device again (its keys may be new): the old subscription goes.
        await c.query('delete from app.push_subscriptions where user_id = app.uid() and endpoint = $1', [endpoint]);
        const { rows } = await c.query(
          'insert into app.push_subscriptions (user_id, endpoint, p256dh, auth, label) values (app.uid(), $1, $2, $3, $4) returning id, label, created',
          [endpoint, p256dh, auth, label],
        );
        // A first device turns notifications on, as they were by default.
        const { rows: had } = await c.query('select 1 from app.notify_settings where user_id = app.uid()');
        if (!had.length) await upsert(c, { ...DEFAULTS, timeZone: as.timeZone || DEFAULTS.timeZone });
        return { id: rows[0].id, label: rows[0].label, created: rows[0].created.toISOString() };
      });
    },

    async unsubscribe(as, id) {
      return db.asUser(mine(as), async (c) => {
        const { rowCount } = await c.query('delete from app.push_subscriptions where id = $1 and user_id = app.uid()', [id]);
        if (!rowCount) throw new HttpError(404, 'device_not_found');
        return { ok: true };
      });
    },

    /** A test message to the user's own devices. */
    async test(as) {
      if (!vapid) throw new HttpError(409, 'push_not_configured');
      return {
        sent: await pushTo((fn) => db.asUser(mine(as), fn), as.userId, { title: 'Mem-Island', body: 'Notifications reach this device.', url: `${appOrigin}/`, tag: 'mem-island-test' }),
      };
    },

    /**
     * The job: for each user who hears of their Inbox, what is new since it last told them,
     * pushed now and emailed from the template `digest` (MI-44). `now` is for tests.
     */
    async run({ now = new Date() } = {}) {
      const { rows: users } = await db.asOwner((c) =>
        c.query(
          `select s.*, u.email as address from app.notify_settings s join app.users u on u.id = s.user_id
           where s.cadence <> 'off' and u.status = 'active' and (s.email or exists (select 1 from app.push_subscriptions p where p.user_id = s.user_id))`,
        ),
      );
      const mails = [];
      let pushed = 0;
      for (const user of users) {
        try {
          const items = [];
          const { rows: tenants } = await db.asOwner((c) =>
            c.query("select m.tenant_id from app.tenant_members m where m.user_id = $1 and m.status = 'active'", [user.user_id]),
          );
          for (const { tenant_id: tenantId } of tenants) {
            const as = { userId: user.user_id, tenantId, via: 'page', timeZone: user.time_zone };
            const inbox = await store.inbox(as);
            const { rows: projects } = await db.asOwner((c) => c.query('select slug, name from app.projects where tenant_id = $1', [tenantId]));
            items.push(...inboxItems(inbox, new Map(projects.map((p) => [p.slug, p.name]))));
          }
          const local = localTime(now, user.time_zone);
          const result = await db.asOwner(async (c) => {
            const ids = items.map((i) => i.id);
            // What left the Inbox is forgotten: news again if it comes back.
            await c.query('delete from app.notified where user_id = $1 and not (item = any($2))', [user.user_id, ids]);
            const { rows: told } = await c.query('select item from app.notified where user_id = $1', [user.user_id]);
            const known = new Set(told.map((r) => r.item));
            const fresh = items.filter((i) => !known.has(i.id));
            const remember = (list) =>
              list.length && c.query('insert into app.notified (user_id, item) select $1, unnest($2::text[]) on conflict do nothing', [user.user_id, list.map((i) => i.id)]);
            if (!user.primed) {
              await remember(items);
              await c.query('update app.notify_settings set primed = true where user_id = $1', [user.user_id]);
              return null;
            }
            if (!fresh.length) return null;
            // Once a day: at its hour or after, once.
            if (user.cadence === 'daily' && (local.hour < user.daily_hour || user.last_daily === local.day)) return null;
            const { push, email } = messages(fresh, appOrigin);
            await remember(fresh);
            if (user.cadence === 'daily') await c.query('update app.notify_settings set last_daily = $2 where user_id = $1', [user.user_id, local.day]);
            return { push: user.push ? push : null, email: user.email && mailFrom ? { to: user.address, values: email } : null };
          });
          if (result) {
            // Pushed once what it told of is kept: past the transaction, never inside it.
            if (result.push) pushed += await pushTo((fn) => db.asOwner(fn), user.user_id, result.push);
            if (result.email) mails.push(result.email);
          }
        } catch (err) {
          log(`notify: ${user.user_id}: ${err.message}`);
        }
      }
      // The emails, from their template, each sent at once through the Worker and logged.
      let mailed = 0;
      for (const mail of mails) if (emails && (await emails.send('digest', mail.to, mail.values)) === 'sent') mailed += 1;
      return { users: users.length, pushed, mailed, emails: [] };
    },
  };
}
