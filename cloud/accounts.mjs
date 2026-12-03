// Accounts: what happens when someone signs in, what the admin approves, and the tokens the
// command line and agents use. These run as the database owner, since they decide what a user
// may see in the first place; the API checks who asks before it calls them.
import { createHash, randomBytes } from 'node:crypto';
import { HttpError, PROJECT_ID, THEMES, oneLine } from '../core/board.mjs';
import { dbError } from './store.mjs';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
// A token made on the page: mi_ and 43 characters, or kb_ as the ones made before 2026-11-02,
// which still work.
const TOKEN = /^(?:mi|kb)_[A-Za-z0-9_-]{43}$/;
/** Whether the bearer is one of the page's tokens (else an OAuth access token or a sign-in). */
export const isPageToken = (token) => /^(?:mi|kb)_/.test(token);

export const hashToken = (token) => createHash('sha256').update(token).digest('hex');

function emailInput(value) {
  const email = typeof value === 'string' ? value.trim().toLowerCase() : '';
  if (!EMAIL.test(email) || email.length > 254) throw new HttpError(400, 'invalid_email');
  return email;
}

const userOut = (u) => ({ id: u.id, email: u.email, name: u.name, status: u.status, isAdmin: u.is_admin, theme: u.theme || THEMES[0] });

/** The service's settings (MI-31, MI-43): the sign-up switch and the announcement, if any. */
const serviceOut = (r) => ({
  signup: r?.signup ?? 'invitation',
  announcement: r?.announcement ? { text: r.announcement, level: r.announcement_level, at: r.announcement_at?.toISOString() ?? null } : null,
});

/** A workspace's subscription, as the console shows it (MI-43): what it comes to each period, in cents. */
const subscriptionOut = (s) => ({
  customer: s.customer,
  subscription: s.subscription,
  plan: s.plan,
  interval: s.interval,
  status: s.status,
  seats: s.seats,
  amount: s.amount ?? null,
  currency: s.currency ?? null,
  periodEnd: s.period_end?.toISOString() ?? null,
  updated: s.updated_at.toISOString(),
});

/**
 * @param db           createDb()
 * @param adminEmail   the address whose account, once verified, is the admin (ADMIN_EMAIL)
 * @param tenant       the slug and name of the tenant made for the admin when there is none
 * @param plans        the billing's PLANS (cloud/plans.mjs), and trialDays its TRIAL_DAYS: none without it
 */
export function createAccounts(db, { adminEmail = '', tenant = { slug: 'main', name: 'Mem-Island' }, plans = null, trialDays = null } = {}) {
  // The billing's plans and trial (cloud/plans.mjs, PLANS and TRIAL_DAYS): without them, no trial and
  // every workspace on comp (ADR-27, MI-144).
  const PLANS = plans;
  const TRIAL_DAYS = trialDays;
  const owner = (work) =>
    db.asOwner(work).catch((err) => {
      throw dbError(err) ?? err;
    });
  // The operator's console (MI-33): the accounts' tables and counts, never the board's content.
  const operator = (work) =>
    db.asOperator(work).catch((err) => {
      throw dbError(err) ?? err;
    });

  async function tenantsOf(c, userId) {
    const { rows } = await c.query(
      `select t.id, t.slug, t.name, t.plan, t.status, t.trial_ends_at, m.role from app.tenant_members m join app.tenants t on t.id = m.tenant_id
       where m.user_id = $1 and m.status = 'active' order by m.created_at, t.slug`,
      [userId],
    );
    // A tenant is a Workspace to its people (MI-28): its plan and whether it is in its trial or read only.
    return rows.map((r) => ({
      id: r.id,
      slug: r.slug,
      name: r.name,
      role: r.role,
      plan: r.plan,
      status: r.status,
      ...(r.trial_ends_at ? { trialEnds: r.trial_ends_at.toISOString() } : {}),
    }));
  }

  /** A workspace id not taken yet, from `name`: its words in Latin letters, then -2, -3… */
  async function freeSlug(c, name) {
    const base =
      String(name)
        .normalize('NFKD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 32)
        .replace(/-+$/, '') || 'workspace';
    for (let n = 1; ; n += 1) {
      const slug = n === 1 ? base : `${base}-${n}`;
      const { rows } = await c.query('select 1 from app.tenants where slug = $1', [slug]);
      if (!rows.length) return slug;
    }
  }

  /**
   * A workspace of the user's own (MI-31), named after them unless named, its admin: on a trial of
   * TRIAL_DAYS with Team's limits if the account had none yet, else read only until it chooses a plan.
   * Without the billing's plans, on comp and active from the start.
   */
  async function ownWorkspace(c, userId, name = '') {
    const {
      rows: [u],
    } = await c.query('select email, name, trialed_at from app.users where id = $1 for update', [userId]);
    const title = (String(name || u.name || u.email.split('@')[0]).trim() || 'Workspace').slice(0, 80);
    const trial = Boolean(PLANS) && !u.trialed_at;
    const {
      rows: [t],
    } = await c.query(
      `insert into app.tenants (slug, name, plan, status, trial_ends_at, created_by)
       values ($1, $2, $7, $3, case when $4 then now() + make_interval(days => $5) end, $6)
       returning id, slug, name, plan, status, trial_ends_at`,
      [await freeSlug(c, title), title, PLANS ? (trial ? 'trialing' : 'read_only') : 'active', trial, TRIAL_DAYS ?? 0, userId, PLANS ? 'team' : 'comp'],
    );
    await c.query("insert into app.tenant_members (tenant_id, user_id, role) values ($1, $2, 'admin')", [t.id, userId]);
    if (trial) await c.query('update app.users set trialed_at = now() where id = $1', [userId]);
    return { slug: t.slug, name: t.name, plan: t.plan, status: t.status, ...(t.trial_ends_at ? { trialEnds: t.trial_ends_at.toISOString() } : {}) };
  }

  /** Marks the account welcomed (MI-44): true the first time alone. */
  async function welcomed(c, userId) {
    const { rowCount } = await c.query('update app.users set welcomed_at = now() where id = $1 and welcomed_at is null', [userId]);
    return rowCount === 1;
  }

  async function firstTenant(c) {
    const { rows } = await c.query('select id from app.tenants order by created_at limit 1');
    if (rows.length) return rows[0].id;
    const made = await c.query('insert into app.tenants (slug, name) values ($1, $2) returning id', [tenant.slug, tenant.name]);
    return made.rows[0].id;
  }

  return {
    /**
     * Records the account behind a verified token and takes up what waits for it: the admin's
     * rights for ADMIN_EMAIL, and the invitations to its address. Both need the address to be
     * verified, so that nobody gets them by typing someone else's.
     */
    async signIn({ sub, email, name = '', emailVerified = false }) {
      if (!UUID.test(sub ?? '')) throw new HttpError(401, 'unauthorized');
      const address = emailInput(email);
      return owner(async (c) => {
        let user;
        try {
          ({ rows: [user] } = await c.query(
            `insert into app.users (id, email, name, seen_at) values ($1, $2, $3, now())
             on conflict (id) do update set email = excluded.email,
               name = case when excluded.name <> '' then excluded.name else app.users.name end, seen_at = now()
             returning *`,
            [sub, address, String(name ?? '').slice(0, 120)],
          ));
        } catch (err) {
          if (err.code === '23505') throw new HttpError(409, 'email_taken');
          throw err;
        }
        if (emailVerified && user.status !== 'disabled') {
          if (adminEmail && address === adminEmail.trim().toLowerCase()) {
            const tenantId = await firstTenant(c);
            await c.query("update app.users set is_admin = true, status = 'active' where id = $1", [sub]);
            await c.query(
              `insert into app.tenant_members (tenant_id, user_id, role) values ($1, $2, 'admin')
               on conflict (tenant_id, user_id) do update set role = 'admin', status = 'active'`,
              [tenantId, sub],
            );
          }
          const { rows: invitations } = await c.query('select * from app.invitations where lower(email) = $1 order by created_at', [address]);
          let taken = 0;
          for (const inv of invitations) {
            const tenantRole = inv.project_id ? 'member' : inv.role === 'admin' ? 'admin' : 'member';
            // A workspace with no room on its plan (MI-28) keeps the invitation waiting: the
            // account signs in all the same.
            await c.query('savepoint invitation');
            try {
              await c.query(
                `insert into app.tenant_members (tenant_id, user_id, role) values ($1, $2, $3)
                 on conflict (tenant_id, user_id) do update set role = case when excluded.role = 'admin' then 'admin' else app.tenant_members.role end`,
                [inv.tenant_id, sub, tenantRole],
              );
              if (inv.project_id) {
                await c.query(
                  `insert into app.project_members (tenant_id, project_id, user_id, role) values ($1, $2, $3, $4)
                   on conflict (project_id, user_id) do update set role = excluded.role`,
                  [inv.tenant_id, inv.project_id, sub, inv.role],
                );
              }
              await c.query('delete from app.invitations where id = $1', [inv.id]);
              await c.query('release savepoint invitation');
              taken += 1;
            } catch (err) {
              await c.query('rollback to savepoint invitation');
              // An invitation Postgres will not take (a role its project has not, MI-165) goes,
              // and the account signs in all the same: it never locks anyone out. One past its
              // plan (KB402) keeps waiting.
              if (err.code !== 'KB402') await c.query('delete from app.invitations where id = $1', [inv.id]);
            }
          }
          if (taken) await c.query("update app.users set status = 'active' where id = $1 and status = 'pending'", [sub]);
          // Open sign-up (MI-31): one that came on its own, verified, gets a workspace of its own on
          // its trial; by invitation only, it waits for the operator, as before.
          else if (user.status === 'pending') {
            const { rows: open } = await c.query("select 1 from app.service where signup = 'open'");
            const { rows: member } = await c.query('select 1 from app.tenant_members where user_id = $1', [sub]);
            if (open.length && !member.length) {
              await ownWorkspace(c, sub);
              await c.query("update app.users set status = 'active' where id = $1", [sub]);
            }
          }
          ({ rows: [user] } = await c.query('select * from app.users where id = $1', [sub]));
        }
        // Welcomed once, the first time it can use the board (MI-44): the API sends the email.
        const welcome = user.status === 'active' && !user.welcomed_at && (await welcomed(c, sub));
        return { user: userOut(user), tenants: user.status === 'active' ? await tenantsOf(c, sub) : [], ...(welcome ? { welcome: true } : {}) };
      });
    },

    /** The page's colours the account chose (THEMES). */
    async setTheme(userId, theme) {
      if (!THEMES.includes(theme)) throw new HttpError(400, 'invalid_theme');
      return owner(async (c) => {
        await c.query('update app.users set theme = $2 where id = $1', [userId, theme === THEMES[0] ? '' : theme]);
        return { theme };
      });
    },

    /** The account and tenants behind a user id, as signIn returns them. */
    async session(userId) {
      return owner(async (c) => {
        const { rows } = await c.query('select * from app.users where id = $1', [userId]);
        if (!rows.length) throw new HttpError(401, 'unauthorized');
        return { user: userOut(rows[0]), tenants: rows[0].status === 'active' ? await tenantsOf(c, userId) : [] };
      });
    },

    // -------------------------------------------------------------------------
    // Tokens

    /** The user and tenant of a token, or null. */
    async verifyToken(token) {
      if (!TOKEN.test(token ?? '')) return null;
      return owner(async (c) => {
        const { rows } = await c.query(
          `update app.api_tokens set last_used_at = now() where hash = $1 and (expires_at is null or expires_at > now())
           returning id, name, user_id, tenant_id, scope, projects`,
          [hashToken(token)],
        );
        if (!rows.length) return null;
        const [t] = rows;
        return { id: t.id, name: t.name, userId: t.user_id, tenantId: t.tenant_id, scope: t.scope, projects: t.projects };
      });
    },

    /** The name Better Auth keeps for an OAuth client, by its id; null when it keeps none. */
    async oauthClient(clientId) {
      return owner(async (c) => {
        const { rows: found } = await c.query(`select to_regclass('neon_auth."oauthClient"') is not null as kept`);
        if (!found[0].kept) return null;
        const { rows } = await c.query('select name, uri from neon_auth."oauthClient" where "clientId" = $1', [clientId]);
        return rows.length ? { name: rows[0].name ?? '', uri: rows[0].uri ?? '' } : null;
      });
    },

    async listTokens(userId) {
      return owner(async (c) => {
        // A token's projects as the page names them; null for all of the user's in its workspace.
        const { rows } = await c.query(
          `select t.id, t.name, t.scope, t.created_at, t.last_used_at, t.expires_at, w.slug as workspace_slug, w.name as workspace_name,
             case when t.projects is null then null else array(
               select json_build_object('id', p.slug, 'name', p.name) from app.projects p where p.id = any (t.projects) order by lower(p.name)
             ) end as projects
           from app.api_tokens t left join app.tenants w on w.id = t.tenant_id
           where t.user_id = $1 order by t.created_at`,
          [userId],
        );
        return rows.map((r) => ({
          id: r.id,
          name: r.name,
          scope: r.scope,
          projects: r.projects,
          // The workspace it works in (MI-30), which the page names where a person has several (MI-176).
          workspace: r.workspace_slug ? { slug: r.workspace_slug, name: r.workspace_name } : null,
          created: r.created_at.toISOString(),
          lastUsed: r.last_used_at?.toISOString() ?? null,
          expires: r.expires_at?.toISOString() ?? null,
        }));
      });
    },

    /**
     * A new token; its text is shown this once, and only its hash is kept. `projects` (their
     * ids, as the page names them) limits it to those of the user's projects; without, it
     * reaches all of them.
     */
    async createToken(userId, tenantId, input) {
      const name = oneLine(input?.name ?? '', 80, 'invalid_name');
      if (!name) throw new HttpError(400, 'invalid_name');
      const scope = input?.scope === 'read' ? 'read' : 'write';
      const days = input?.days === undefined || input?.days === null ? null : Number(input.days);
      if (days !== null && !(Number.isInteger(days) && days >= 1 && days <= 3650)) throw new HttpError(400, 'invalid_days');
      let slugs = null;
      if (input?.projects !== undefined && input?.projects !== null) {
        if (!Array.isArray(input.projects) || !input.projects.length || input.projects.length > 100) throw new HttpError(400, 'invalid_projects');
        if (!input.projects.every((p) => typeof p === 'string' && PROJECT_ID.test(p))) throw new HttpError(400, 'invalid_projects');
        slugs = [...new Set(input.projects)];
      }
      const token = `mi_${randomBytes(32).toString('base64url')}`;
      return owner(async (c) => {
        let projects = null;
        if (slugs) {
          // Only projects of the tenant the user is a member of, as the page lists them.
          const { rows } = await c.query(
            `select p.id, p.slug from app.projects p
             join app.project_members m on m.project_id = p.id and m.user_id = $1
             where p.tenant_id = $2 and p.slug = any ($3)`,
            [userId, tenantId, slugs],
          );
          const missing = slugs.find((s) => !rows.some((r) => r.slug === s));
          if (missing) throw new HttpError(404, 'project_not_found', { project: missing });
          projects = rows.map((r) => r.id);
        }
        const { rows } = await c.query(
          `insert into app.api_tokens (user_id, tenant_id, name, hash, scope, expires_at, projects)
           values ($1, $2, $3, $4, $5, case when $6::int is null then null else now() + make_interval(days => $6::int) end, $7)
           returning id, expires_at`,
          [userId, tenantId, name, hashToken(token), scope, days, projects],
        );
        return { id: rows[0].id, name, scope, projects: slugs, expires: rows[0].expires_at?.toISOString() ?? null, token };
      });
    },

    async deleteToken(userId, tokenId) {
      if (!UUID.test(tokenId ?? '')) throw new HttpError(404, 'token_not_found');
      return owner(async (c) => {
        const { rowCount } = await c.query('delete from app.api_tokens where id = $1 and user_id = $2', [tokenId, userId]);
        if (!rowCount) throw new HttpError(404, 'token_not_found');
      });
    },

    // -------------------------------------------------------------------------
    // The admin's work: every account, their approval, the tenants and the invitations.

    async listUsers() {
      return operator(async (c) => {
        const { rows } = await c.query(`
          select u.*, coalesce(jsonb_agg(jsonb_build_object('slug', t.slug, 'name', t.name, 'role', m.role, 'status', m.status))
            filter (where t.id is not null), '[]') as tenants,
            (select s.providers from app.sign_in_methods s where s.user_id = u.id) as providers
          from app.users u
          left join app.tenant_members m on m.user_id = u.id
          left join app.tenants t on t.id = m.tenant_id
          group by u.id order by (u.status = 'pending') desc, lower(u.email)`);
        // How each signs in (MI-43): with a password, with GitHub; nothing else of Auth's.
        const signIn = (providers) => (providers ?? []).map((p) => (p === 'credential' ? 'password' : p === 'github' ? 'GitHub' : p));
        return rows.map((r) => ({ ...userOut(r), created: r.created_at.toISOString(), seen: r.seen_at?.toISOString() ?? null, tenants: r.tenants, signIn: signIn(r.providers) }));
      });
    },

    /**
     * Approves (into the workspace named, else one of its own on its trial: nobody joins another's
     * uninvited, MI-31), disables or re-enables an account.
     */
    async updateUser(adminId, userId, input) {
      if (!UUID.test(userId ?? '')) throw new HttpError(404, 'user_not_found');
      const status = input?.status;
      if (!['active', 'disabled'].includes(status)) throw new HttpError(400, 'invalid_status');
      if (userId === adminId && status !== 'active') throw new HttpError(409, 'cannot_disable_self');
      return operator(async (c) => {
        const { rows } = await c.query('update app.users set status = $2 where id = $1 returning *', [userId, status]);
        if (!rows.length) throw new HttpError(404, 'user_not_found');
        if (status === 'active') {
          let tenantId;
          if (input.tenant !== undefined) {
            const t = await c.query('select id from app.tenants where slug = $1', [input.tenant]);
            if (!t.rows.length) throw new HttpError(404, 'tenant_not_found');
            tenantId = t.rows[0].id;
          } else {
            const has = await c.query('select 1 from app.tenant_members where user_id = $1', [userId]);
            if (!has.rows.length) await ownWorkspace(c, userId);
          }
          if (tenantId) {
            const role = input.role === 'admin' ? 'admin' : 'member';
            await c.query(
              `insert into app.tenant_members (tenant_id, user_id, role) values ($1, $2, $3)
               on conflict (tenant_id, user_id) do update set status = 'active', role = excluded.role`,
              [tenantId, userId, role],
            );
          }
          // Let in for the first time, it is welcomed (MI-44): the API sends the email.
          if (await welcomed(c, userId)) return { ...userOut(rows[0]), welcome: true };
        }
        return userOut(rows[0]);
      });
    },

    /**
     * PLANS (cloud/plans.mjs) into app.plans, where Postgres keeps them (MI-28): the app calls it
     * when it starts, so that a change of the plans' numbers goes live with its deploy.
     */
    async syncPlans() {
      if (!PLANS) return 0;
      const plans = Object.fromEntries(
        Object.entries(PLANS).map(([id, p]) => [id, { projects: p.projects, people: p.people, admins: p.admins, admin_makes_projects: p.adminMakesProjects }]),
      );
      return owner(async (c) => {
        const { rowCount } = await c.query(
          `update app.plans l set projects = v.projects, people = v.people, admins = v.admins, admin_makes_projects = v.admin_makes_projects
           from jsonb_each($1::jsonb) j(id, d), jsonb_to_record(j.d) v(projects int, people int, admins int, admin_makes_projects boolean)
           where l.id = j.id
             and (l.projects, l.people, l.admins, l.admin_makes_projects) is distinct from (v.projects, v.people, v.admins, v.admin_makes_projects)`,
          [JSON.stringify(plans)],
        );
        return { changed: rowCount };
      });
    },

    /** A new workspace of the user's own (MI-31): on a trial if the account had none, else read only until it chooses a plan. */
    async createWorkspace(userId, input) {
      const name = oneLine(input?.name ?? '', 80, 'invalid_name');
      return owner(async (c) => {
        const { rows } = await c.query("select 1 from app.users where id = $1 and status = 'active'", [userId]);
        if (!rows.length) throw new HttpError(403, 'not_approved');
        return ownWorkspace(c, userId, name);
      });
    },

    /**
     * The operator's switch (MI-31): sign-up open, or by invitation only; and the announcement to
     * everyone (MI-43), shown on the page until it is taken down.
     */
    async service() {
      return operator(async (c) => serviceOut((await c.query('select * from app.service')).rows[0]));
    },
    async setService(input) {
      if (!input || typeof input !== 'object') throw new HttpError(400, 'invalid_body');
      const { signup } = input;
      if (signup !== undefined && !['open', 'invitation'].includes(signup)) throw new HttpError(400, 'invalid_signup');
      let announcement;
      if (input.announcement !== undefined) {
        announcement = input.announcement === null ? null : oneLine(input.announcement, 300, 'invalid_announcement') || null;
        if (input.level !== undefined && !['info', 'warning'].includes(input.level)) throw new HttpError(400, 'invalid_announcement');
      }
      return operator(async (c) => {
        if (signup !== undefined) await c.query('update app.service set signup = $1', [signup]);
        if (announcement !== undefined) {
          await c.query('update app.service set announcement = $1, announcement_level = $2, announcement_at = case when $1::text is null then null else now() end', [
            announcement,
            input.level ?? 'info',
          ]);
        }
        return serviceOut((await c.query('select * from app.service')).rows[0]);
      });
    },

    /** The announcement to everyone (MI-43), as the page shows it: null when there is none. */
    async announcement() {
      return owner(async (c) => serviceOut((await c.query('select * from app.service')).rows[0]).announcement);
    },

    /** Whether sign-up is open or by invitation (MI-76), as the sign-up form says it: for anyone, signed in or not. */
    async signup() {
      return owner(async (c) => serviceOut((await c.query('select * from app.service')).rows[0]).signup);
    },

    /**
     * The console's Overview (MI-43), counts alone: workspaces by plan and status, the trials that end
     * within a week, new accounts and those seen this week, what the subscriptions come to a month,
     * the payments that failed, and this month's calls to models.
     */
    async overview() {
      return operator(async (c) => {
        const { rows: workspaces } = await c.query('select plan, status, count(*)::int as n from app.tenants group by 1, 2 order by 1, 2');
        const { rows: ending } = await c.query(
          `select slug, name, trial_ends_at from app.tenants
           where status = 'trialing' and trial_ends_at between now() and now() + interval '7 days' order by trial_ends_at`,
        );
        const {
          rows: [accounts],
        } = await c.query(
          `select count(*)::int as total, count(*) filter (where created_at > now() - interval '7 days')::int as new,
             count(*) filter (where seen_at > now() - interval '7 days')::int as seen, count(*) filter (where status = 'pending')::int as waiting
           from app.users`,
        );
        // A month's worth: a year's amount over twelve; the subscriptions Stripe keeps (past_due too).
        const { rows: revenue } = await c.query(
          `select coalesce(currency, 'usd') as currency, sum(case when interval = 'year' then amount / 12.0 else amount end)::bigint as monthly, count(*)::int as subscriptions
           from app.subscriptions where status in ('active', 'trialing', 'past_due') and amount is not null group by 1 order by 1`,
        );
        const { rows: failed } = await c.query(
          `select e.at, t.slug, t.name, s.status from app.billing_events e left join app.tenants t on t.id = e.tenant_id
             left join app.subscriptions s on s.tenant_id = e.tenant_id
           where e.type = 'invoice.payment_failed' and e.at > now() - interval '30 days' order by e.at desc limit 50`,
        );
        const { rows: ai } = await c.query(
          "select kind, sum(calls)::int as calls from app.ai_use where month = date_trunc('month', now() at time zone 'UTC')::date group by 1 order by 1",
        );
        return {
          workspaces: workspaces.map((r) => ({ plan: r.plan, status: r.status, count: r.n })),
          trialsEnding: ending.map((r) => ({ slug: r.slug, name: r.name, trialEnds: r.trial_ends_at.toISOString() })),
          accounts,
          revenue: revenue.map((r) => ({ currency: r.currency, monthly: r.monthly, subscriptions: r.subscriptions })),
          failedPayments: failed.map((r) => ({ at: r.at.toISOString(), slug: r.slug ?? null, name: r.name ?? null, status: r.status ?? null })),
          ai: Object.fromEntries(ai.map((r) => [r.kind, r.calls])),
        };
      });
    },

    /** A workspace in full, as the console opens it (MI-43): its members, its subscription and payments, its projects by count. */
    async tenant(slug) {
      return operator(async (c) => {
        const { rows } = await c.query(
          `select t.id, t.slug, t.name, t.plan, t.status, t.trial_ends_at, t.created_at, f.projects, f.members, f.last_active
           from app.tenants t join app.workspace_figures f on f.tenant_id = t.id where t.slug = $1`,
          [slug],
        );
        if (!rows.length) throw new HttpError(404, 'tenant_not_found');
        const [t] = rows;
        const { rows: members } = await c.query(
          `select u.id, u.email, u.name, u.seen_at, m.role, m.status from app.tenant_members m join app.users u on u.id = m.user_id
           where m.tenant_id = $1 order by (m.role = 'admin') desc, lower(u.email)`,
          [t.id],
        );
        const { rows: subs } = await c.query('select * from app.subscriptions where tenant_id = $1', [t.id]);
        const { rows: events } = await c.query('select id, type, at from app.billing_events where tenant_id = $1 order by at desc limit 50', [t.id]);
        const { rows: invited } = await c.query('select id, email, role, created_at from app.invitations where tenant_id = $1 and project_id is null order by created_at desc', [t.id]);
        return {
          slug: t.slug,
          name: t.name,
          plan: t.plan,
          status: t.status,
          trialEnds: t.trial_ends_at?.toISOString() ?? null,
          created: t.created_at.toISOString(),
          projects: t.projects,
          lastActive: t.last_active?.toISOString() ?? null,
          members: members.map((m) => ({ id: m.id, email: m.email, name: m.name, role: m.role, status: m.status, seen: m.seen_at?.toISOString() ?? null })),
          invitations: invited.map((i) => ({ id: i.id, email: i.email, role: i.role, created: i.created_at.toISOString() })),
          subscription: subs[0] ? subscriptionOut(subs[0]) : null,
          payments: events.map((e) => ({ id: e.id, type: e.type, at: e.at.toISOString() })),
        };
      });
    },

    /** Every subscription with its workspace, and Stripe's latest events (MI-43). */
    async subscriptions() {
      return operator(async (c) => {
        const { rows } = await c.query('select s.*, t.slug, t.name from app.subscriptions s join app.tenants t on t.id = s.tenant_id order by s.updated_at desc');
        const { rows: events } = await c.query(
          'select e.id, e.type, e.at, t.slug, t.name from app.billing_events e left join app.tenants t on t.id = e.tenant_id order by e.at desc limit 200',
        );
        return {
          subscriptions: rows.map((r) => ({ slug: r.slug, name: r.name, ...subscriptionOut(r) })),
          events: events.map((e) => ({ id: e.id, type: e.type, at: e.at.toISOString(), slug: e.slug ?? null, name: e.name ?? null })),
        };
      });
    },

    async listTenants() {
      return operator(async (c) => {
        // Counts alone (app.workspace_figures), and this month's AI use by kind (MI-29).
        const { rows } = await c.query(`
          select t.slug, t.name, t.plan, t.status, t.trial_ends_at, t.created_at, f.members, f.projects, f.last_active,
            s.plan as paid_plan, s.interval, s.status as paid_status, s.seats, s.customer,
            coalesce((select jsonb_object_agg(a.kind, a.calls) from app.ai_use a
              where a.tenant_id = t.id and a.month = date_trunc('month', now() at time zone 'UTC')::date), '{}') as ai
          from app.tenants t join app.workspace_figures f on f.tenant_id = t.id left join app.subscriptions s on s.tenant_id = t.id
          order by t.created_at`);
        return rows.map((r) => ({
          slug: r.slug,
          name: r.name,
          plan: r.plan,
          status: r.status,
          trialEnds: r.trial_ends_at?.toISOString() ?? null,
          created: r.created_at.toISOString(),
          members: r.members,
          projects: r.projects,
          lastActive: r.last_active?.toISOString() ?? null,
          ai: r.ai,
          // Its subscription in Stripe (MI-32), and its customer there.
          subscription: r.customer ? { plan: r.paid_plan, interval: r.interval, status: r.paid_status, seats: r.seats, customer: r.customer } : null,
        }));
      });
    },

    /**
     * The operator gives or takes comp, or sets a workspace's plan or status (MI-33): to a plan only
     * when it fits; or extends its trial by `trialDays` (MI-43), from its end or from today, whichever
     * is later, the workspace in its trial again.
     */
    async updateTenant(slug, input) {
      const plan = input?.plan;
      const trialDays = input?.trialDays;
      let status = input?.status;
      if (plan !== undefined && !Object.keys(PLANS ?? {}).includes(plan)) throw new HttpError(400, 'invalid_plan');
      if (status !== undefined && !['active', 'trialing', 'read_only'].includes(status)) throw new HttpError(400, 'invalid_status');
      if (trialDays !== undefined && !(Number.isInteger(trialDays) && trialDays >= 1 && trialDays <= 90)) throw new HttpError(400, 'invalid_trial_days');
      if (trialDays !== undefined) status = 'trialing';
      return operator(async (c) => {
        const { rows } = await c.query(
          `update app.tenants set plan = coalesce($2, plan), status = coalesce($3, status),
             trial_ends_at = case when $4::int is null then trial_ends_at else greatest(coalesce(trial_ends_at, now()), now()) + make_interval(days => $4::int) end
           where slug = $1
           returning slug, name, plan, status, trial_ends_at`,
          [slug, plan ?? null, status ?? null, trialDays ?? null],
        );
        if (!rows.length) throw new HttpError(404, 'tenant_not_found');
        const [t] = rows;
        return { slug: t.slug, name: t.name, plan: t.plan, status: t.status, trialEnds: t.trial_ends_at?.toISOString() ?? null };
      });
    },

    async createTenant(input) {
      const slug = input?.slug;
      if (typeof slug !== 'string' || !PROJECT_ID.test(slug)) throw new HttpError(400, 'invalid_slug');
      const name = oneLine(input?.name ?? '', 80, 'invalid_name');
      if (!name) throw new HttpError(400, 'invalid_name');
      return operator(async (c) => {
        try {
          await c.query('insert into app.tenants (slug, name) values ($1, $2)', [slug, name]);
        } catch (err) {
          if (err.code === '23505') throw new HttpError(409, 'tenant_exists');
          throw err;
        }
        return { slug, name };
      });
    },

    /** An invitation into a tenant: the account it reaches is approved when it signs in. */
    async invite(adminId, input) {
      const email = emailInput(input?.email);
      const role = input?.role === 'admin' ? 'admin' : 'member';
      return operator(async (c) => {
        const t = input?.tenant
          ? await c.query('select id, name from app.tenants where slug = $1', [input.tenant])
          : await c.query('select id, name from app.tenants where id = $1', [await firstTenant(c)]);
        if (!t.rows.length) throw new HttpError(404, 'tenant_not_found');
        const { rows } = await c.query(
          `insert into app.invitations (tenant_id, email, role, invited_by) values ($1, $2, $3, $4)
           on conflict (tenant_id, lower(email), coalesce(project_id, '00000000-0000-0000-0000-000000000000')) do update set role = excluded.role
           returning id`,
          [t.rows[0].id, email, role, adminId],
        );
        return { id: rows[0].id, email, role, workspace: t.rows[0].name, tenantId: t.rows[0].id };
      });
    },

    async listInvitations() {
      return operator(async (c) => {
        const { rows } = await c.query(`
          select i.id, i.email, i.role, i.created_at, t.slug as tenant, t.name as workspace
          from app.invitations i join app.tenants t on t.id = i.tenant_id
          order by i.created_at desc`);
        // Into a workspace alone: a project's invitations are its owners' business (045).
        return rows.map((r) => ({ id: r.id, email: r.email, role: r.role, tenant: r.tenant, workspace: r.workspace, created: r.created_at.toISOString() }));
      });
    },

    async deleteInvitation(invitationId) {
      if (!UUID.test(invitationId ?? '')) throw new HttpError(404, 'invitation_not_found');
      return operator(async (c) => {
        const { rowCount } = await c.query('delete from app.invitations where id = $1', [invitationId]);
        if (!rowCount) throw new HttpError(404, 'invitation_not_found');
      });
    },

    // -------------------------------------------------------------------------
    // The console's audit (MI-42): the owner's alone, kept whole.

    /**
     * Records an action of the console's. A sign-in (`action` sign_in) is recorded once a session
     * (`session`): true when it is new, false when the session was seen already.
     */
    async audit({ userId, email, action, details = null, address = null, session = null }) {
      return owner(async (c) => {
        const { rowCount } = await c.query(
          `insert into app.operator_audit (user_id, email, action, details, address, session) values ($1, $2, $3, $4, $5, $6)
           on conflict (user_id, session) where action = 'sign_in' do nothing`,
          [userId, email, String(action).slice(0, 200), details == null ? null : String(details).slice(0, 2000), address ? String(address).slice(0, 64) : null, session ? String(session).slice(0, 200) : null],
        );
        return rowCount === 1;
      });
    },

    /** The audit, the latest first. */
    async auditLog({ limit = 300 } = {}) {
      return owner(async (c) => {
        const { rows } = await c.query('select id, at, email, action, details, address from app.operator_audit order by at desc, id desc limit $1', [limit]);
        return rows.map((r) => ({ id: r.id, at: r.at.toISOString(), email: r.email, action: r.action, details: r.details, address: r.address }));
      });
    },

    /** Forgets the changes older than a day: the pages that follow them read only the new ones. */
    async pruneChanges() {
      return owner(async (c) => (await c.query("delete from app.changes where at < now() - interval '1 day'")).rowCount);
    },

    /** Forgets the MCP calls older than a year (MI-25): Insights compare periods within it. */
    async pruneCalls() {
      return owner(async (c) => {
        // A session's cursor (ADR-29) goes with its calls.
        await c.query("delete from app.session_cursors where updated < now() - interval '1 year'");
        return (await c.query("delete from app.mcp_calls where at < now() - interval '1 year'")).rowCount;
      });
    },
  };
}
