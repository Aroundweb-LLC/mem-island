// Mem-Island's emails (MI-44), sent from their templates (core/emails.mjs, and the operator's
// edits in app.email_templates) through the board's Worker, which alone holds the send_email
// binding of Cloudflare's Email Sending: the app posts each email to <APP_ORIGIN>/internal/mail
// with its CRON_SECRET (cloudflare/worker.mjs), and the Worker sends it at once. Every email goes
// in app.email_log, its kind, to whom, when and whether the provider took it, never its text. The
// console's reads and edits run as the operator (045); the sending as the owner.
import { HttpError } from '../core/board.mjs';
import { EMAILS, emailOf, emailTemplateInput, renderEmail, sampleEmail } from '../core/emails.mjs';
import { dbError } from './store.mjs';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const LOG_MAX = 300;

/** Posts an email to the Worker, which sends it: { ok } or { ok: false, error }. `fetch` is the tests'. */
export function createMailer({ url, secret, fetch = globalThis.fetch } = {}) {
  if (!url || !secret) return null;
  return async (email) => {
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { Authorization: `Bearer ${secret}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(email),
      });
      const body = await res.json().catch(() => ({}));
      if (res.ok && body.ok) return { ok: true };
      return { ok: false, error: String(body.error ?? `the Worker answered ${res.status}`).slice(0, 300) };
    } catch (err) {
      return { ok: false, error: String(err?.message ?? err).slice(0, 300) };
    }
  };
}

/** The name an email greets someone by: theirs, else their address before its @. */
export const greeting = (person) => String(person?.name || '').trim() || String(person?.email ?? '').split('@')[0];

/**
 * `mailer` (createMailer) and `from` (MAIL_FROM) send; without them each email is logged as
 * skipped. `appOrigin` and `mcpOrigin` are the board's addresses, for the links.
 */
export function createEmails(db, { mailer = null, from = '', appOrigin = '', mcpOrigin = '', log = () => {} } = {}) {
  const app = String(appOrigin).replace(/\/+$/, '');
  const mcp = `${String(mcpOrigin || appOrigin).replace(/\/+$/, '')}/mcp`;
  const operator = (work) =>
    db.asOperator(work).catch((err) => {
      throw dbError(err) ?? err;
    });

  /** A kind's template as it is sent: the operator's, else the default. */
  async function template(c, kind) {
    const email = emailOf(kind);
    const { rows } = await c.query('select subject, body, enabled, updated_at, updated_by from app.email_templates where kind = $1', [kind]);
    const row = rows[0];
    return {
      subject: row?.subject ?? email.subject,
      body: row?.body ?? email.body,
      enabled: email.optional ? (row?.enabled ?? true) : true,
      edited: Boolean(row?.subject),
      updated: row?.updated_at?.toISOString() ?? null,
    };
  }

  /**
   * Sends an email of `kind` to `to` with `values`, and logs it: sent, failed (the provider's
   * answer kept), off (the operator turned it off) or skipped (no email here). Never throws.
   */
  async function send(kind, to, values = {}, { tenantId = null } = {}) {
    if (!emailOf(kind) || !EMAIL.test(to ?? '')) {
      log(`email: ${kind} not sent: no such email or address`);
      return 'failed';
    }
    let status;
    let error = null;
    try {
      const t = await db.asOwner((c) => template(c, kind));
      if (!t.enabled) status = 'off';
      else if (!mailer || !from) {
        status = 'skipped';
        error = 'Email is not set up here (MAIL_FROM).';
      } else {
        const { subject, text, html } = renderEmail(t, values);
        const result = await mailer({ from, to, subject, text, html });
        status = result.ok ? 'sent' : 'failed';
        if (!result.ok) {
          error = result.error;
          log(`email: ${kind} failed: ${result.error}`);
        }
      }
    } catch (err) {
      status = 'failed';
      error = String(err?.message ?? err).slice(0, 300);
      log(`email: ${kind} failed: ${error}`);
    }
    await db
      .asOwner((c) =>
        c.query('insert into app.email_log (kind, to_address, tenant_id, status, error) values ($1, $2, $3, $4, $5)', [
          kind,
          to.toLowerCase(),
          UUID.test(tenantId ?? '') ? tenantId : null,
          status,
          error,
        ]),
      )
      .catch((err) => log(`email: the log: ${err.message}`));
    return status;
  }

  return {
    send,

    /** Welcome (once, the account's welcomed_at says so): `user` is { email, name }. */
    welcome: (user) => send('welcome', user.email, { name: greeting(user), link: `${app}/`, mcp }),

    /** An invitation into a workspace or a project: `into` says which, `role` as what ("a member"). */
    invitation: ({ to, inviter, into, role, tenantId }) =>
      send('invitation', to, { inviter: greeting(inviter), into, role, email: to, link: `${app}/` }, { tenantId }),

    /** A project deleted, to each of its other members ({ email, name }). */
    async projectDeleted({ project, workspace, by, members, tenantId }) {
      for (const member of members) await send('project_deleted', member.email, { name: greeting(member), project, workspace, by: greeting(by) }, { tenantId });
    },

    // -------------------------------------------------------------------------
    // The console's (the operator's)

    /** Every email with its template as it is sent, its default, and its placeholders' samples. */
    async templates() {
      return operator(async (c) =>
        Promise.all(
          EMAILS.map(async (e) => ({
            kind: e.kind,
            label: e.label,
            when: e.when,
            optional: Boolean(e.optional),
            auth: Boolean(e.auth),
            placeholders: e.placeholders,
            default: { subject: e.subject, body: e.body },
            ...(await template(c, e.kind)),
          })),
        ),
      );
    },

    /** The operator's template for `kind` (checked as core/emails.mjs says), kept with its version. */
    async save(kind, input, userId) {
      const t = emailTemplateInput(kind, input);
      return operator(async (c) => {
        await c.query(
          `insert into app.email_templates (kind, subject, body, enabled, updated_at, updated_by) values ($1, $2, $3, $4, now(), $5)
           on conflict (kind) do update set subject = excluded.subject, body = excluded.body, enabled = excluded.enabled, updated_at = now(), updated_by = excluded.updated_by`,
          [kind, t.subject, t.body, t.enabled, userId],
        );
        return { kind, ...(await template(c, kind)) };
      });
    },

    /** Back to the default text (a version of its own); on or off stays as it is. */
    async reset(kind, userId) {
      if (!emailOf(kind)) throw new HttpError(404, 'email_not_found');
      return operator(async (c) => {
        await c.query(
          `insert into app.email_templates (kind, subject, body, enabled, updated_at, updated_by) values ($1, null, null, true, now(), $2)
           on conflict (kind) do update set subject = null, body = null, updated_at = now(), updated_by = excluded.updated_by`,
          [kind, userId],
        );
        return { kind, ...(await template(c, kind)) };
      });
    },

    /** A template's versions, the latest first: null text is the default's. */
    async versions(kind) {
      if (!emailOf(kind)) throw new HttpError(404, 'email_not_found');
      return operator(async (c) => {
        const { rows } = await c.query(
          `select v.subject, v.body, v.enabled, v.at, u.email as by from app.email_template_versions v left join app.users u on u.id = v.by
           where v.kind = $1 order by v.at desc, v.id desc limit 50`,
          [kind],
        );
        return rows.map((r) => ({ subject: r.subject, body: r.body, enabled: r.enabled, at: r.at.toISOString(), by: r.by ?? null }));
      });
    },

    /**
     * A test of `kind` to the operator, with its placeholders' samples: the text given (as the
     * console has it, unsaved), else the template as it is sent.
     */
    async test(kind, input, to) {
      if (!emailOf(kind)) throw new HttpError(404, 'email_not_found');
      const draft = input?.subject !== undefined || input?.body !== undefined ? emailTemplateInput(kind, { ...input, enabled: true }) : null;
      const t = draft ?? (await db.asOwner((c) => template(c, kind)));
      if (!mailer || !from) throw new HttpError(409, 'email_not_configured');
      const { subject, text, html } = sampleEmail(kind, t);
      const result = await mailer({ from, to, subject: `[Test] ${subject}`.slice(0, 200), text, html });
      await db.asOwner((c) =>
        c.query('insert into app.email_log (kind, to_address, status, error) values ($1, $2, $3, $4)', [kind, to.toLowerCase(), result.ok ? 'sent' : 'failed', result.ok ? null : result.error]),
      );
      if (!result.ok) throw new HttpError(502, 'email_failed', { message: result.error });
      return { sent: to };
    },

    /** The log, the latest first: of one kind, or to an address (a part of it), if asked. */
    async log({ kind = '', to = '' } = {}) {
      return operator(async (c) => {
        const { rows } = await c.query(
          `select l.id, l.kind, l.to_address, l.at, l.status, l.error, t.name as workspace from app.email_log l left join app.tenants t on t.id = l.tenant_id
           where ($1 = '' or l.kind = $1) and ($2 = '' or l.to_address like '%' || $2 || '%')
           order by l.at desc, l.id desc limit ${LOG_MAX}`,
          [String(kind ?? ''), String(to ?? '').toLowerCase().replace(/[%_\\]/g, '')],
        );
        return rows.map((r) => ({ id: r.id, kind: r.kind, to: r.to_address, at: r.at.toISOString(), status: r.status, error: r.error, workspace: r.workspace ?? null }));
      });
    },

    /** Forgets the log older than a year. */
    prune: () => db.asOwner(async (c) => (await c.query("delete from app.email_log where at < now() - interval '1 year'")).rowCount),
  };
}
