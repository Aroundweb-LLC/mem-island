// A workspace's settings (MI-34), its admins' on the page: its name, its members and their roles,
// the invitations into it (no longer the operator's alone), and its use against its plan's limits.
// Its plan and billing are cloud/billing.mjs's (Checkout and the Customer Portal). These run as the
// owner once the request's account is found to be the workspace's admin, as billing's do; Postgres
// still keeps the plan's limits (042, plan_limit), and a read-only workspace's admins still use them,
// to make it fit a plan. `plans` are the billing's (cloud/plans.mjs, PLANS): without them, no limits
// (ADR-27, MI-144).
import { HttpError, oneLine } from '../core/board.mjs';
import { dbError } from './store.mjs';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const ROLES = ['admin', 'member'];

export function createWorkspaceSettings(db, { emails = null, plans = null } = {}) {
  const PLANS = plans ?? {};
  const owner = (work) =>
    db.asOwner(work).catch((err) => {
      throw dbError(err) ?? err;
    });

  /** The request's workspace, locked for this change, with the account's role in it: its admin's alone. */
  async function adminOf(c, as) {
    const { rows } = await c.query(
      `select t.id, t.slug, t.name, t.plan, t.status, t.trial_ends_at, m.role from app.tenants t
       join app.tenant_members m on m.tenant_id = t.id and m.user_id = $2 and m.status = 'active'
       where t.id = $1 for update of t`,
      [as.tenantId, as.userId],
    );
    if (!rows.length) throw new HttpError(404, 'tenant_not_found');
    if (rows[0].role !== 'admin') throw new HttpError(403, 'workspace_admin_only');
    return rows[0];
  }

  /** Its use against its plan's limits and Personal's: what is over, by how much. */
  async function useOf(c, w) {
    const {
      rows: [n],
    } = await c.query(
      `select (select count(*)::int from app.projects where tenant_id = $1) as projects,
         (select count(*)::int from app.tenant_members where tenant_id = $1 and status = 'active') as people,
         (select count(*)::int from app.tenant_members where tenant_id = $1 and status = 'active' and role = 'admin') as admins,
         (select count(*)::int from app.invitations where tenant_id = $1 and project_id is null) as invited`,
      [w.id],
    );
    const over = (plan) =>
      ['projects', 'people', 'admins']
        .filter((k) => PLANS[plan]?.[k] != null && n[k] > PLANS[plan][k])
        .map((k) => ({ limit: k, most: PLANS[plan][k], has: n[k] }));
    return { ...n, limits: PLANS[w.plan] ?? null, ...(plans ? { personal: { fits: !over('personal').length, over: over('personal') } } : {}) };
  }

  async function settings(c, w) {
    const { rows: members } = await c.query(
      `select u.id, u.email, u.name, u.seen_at, m.role from app.tenant_members m join app.users u on u.id = m.user_id
       where m.tenant_id = $1 and m.status = 'active' order by (m.role = 'admin') desc, lower(coalesce(nullif(u.name, ''), u.email))`,
      [w.id],
    );
    const { rows: invitations } = await c.query(
      'select id, email, role, created_at from app.invitations where tenant_id = $1 and project_id is null order by created_at desc',
      [w.id],
    );
    return {
      slug: w.slug,
      name: w.name,
      plan: w.plan,
      status: w.status,
      trialEnds: w.trial_ends_at?.toISOString() ?? null,
      members: members.map((m) => ({ id: m.id, email: m.email, name: m.name, role: m.role, seen: m.seen_at?.toISOString() ?? null })),
      invitations: invitations.map((i) => ({ id: i.id, email: i.email, role: i.role, created: i.created_at.toISOString() })),
      use: await useOf(c, w),
    };
  }

  /** The only admin cannot leave nor stop being one: someone must keep the workspace. */
  async function keepAnAdmin(c, w, userId) {
    const { rows } = await c.query(
      "select count(*)::int as n from app.tenant_members where tenant_id = $1 and status = 'active' and role = 'admin' and user_id <> $2",
      [w.id, userId],
    );
    if (!rows[0].n) throw new HttpError(409, 'last_admin');
  }

  return {
    /** The workspace's settings, for its admin. */
    get: (as) => owner(async (c) => settings(c, await adminOf(c, as))),

    async rename(as, input) {
      const name = oneLine(input?.name ?? '', 80, 'invalid_name');
      if (!name) throw new HttpError(400, 'invalid_name');
      return owner(async (c) => {
        const w = await adminOf(c, as);
        await c.query('update app.tenants set name = $2 where id = $1', [w.id, name]);
        return settings(c, { ...w, name });
      });
    },

    /**
     * An invitation into the workspace (MI-34): the account it reaches joins as `role` when it signs in
     * with that address, verified. Within the plan: on Personal, room for one more person, and one admin.
     * The person is told by email.
     */
    async invite(as, input, inviter) {
      const email = typeof input?.email === 'string' ? input.email.trim().toLowerCase() : '';
      if (!EMAIL.test(email) || email.length > 254) throw new HttpError(400, 'invalid_email');
      const role = input?.role === 'admin' ? 'admin' : 'member';
      const result = await owner(async (c) => {
        const w = await adminOf(c, as);
        const { rows: member } = await c.query(
          "select 1 from app.tenant_members m join app.users u on u.id = m.user_id where m.tenant_id = $1 and lower(u.email) = $2 and m.status = 'active'",
          [w.id, email],
        );
        if (member.length) throw new HttpError(409, 'already_member');
        const limits = PLANS[w.plan] ?? {};
        const use = await useOf(c, w);
        if (limits.people != null && use.people + use.invited >= limits.people) throw new HttpError(402, 'plan_limit', { limit: 'people', most: limits.people, liftedBy: 'team' });
        if (role === 'admin' && limits.admins != null && use.admins >= limits.admins) throw new HttpError(402, 'plan_limit', { limit: 'admins', most: limits.admins, liftedBy: 'team' });
        const { rows } = await c.query(
          `insert into app.invitations (tenant_id, email, role, invited_by) values ($1, $2, $3, $4)
           on conflict (tenant_id, lower(email), coalesce(project_id, '00000000-0000-0000-0000-000000000000')) do update set role = excluded.role
           returning id`,
          [w.id, email, role, as.userId],
        );
        return { id: rows[0].id, workspace: w.name, settings: await settings(c, w) };
      });
      if (emails) await emails.invitation({ to: email, inviter, into: `the workspace ${result.workspace}`, role: role === 'admin' ? 'its admin' : 'a member', tenantId: as.tenantId });
      return result.settings;
    },

    async withdraw(as, invitationId) {
      if (!UUID.test(invitationId ?? '')) throw new HttpError(404, 'invitation_not_found');
      return owner(async (c) => {
        const w = await adminOf(c, as);
        const { rowCount } = await c.query('delete from app.invitations where id = $1 and tenant_id = $2 and project_id is null', [invitationId, w.id]);
        if (!rowCount) throw new HttpError(404, 'invitation_not_found');
        return settings(c, w);
      });
    },

    /** A member made admin or member; Postgres keeps Personal's one admin. */
    async setRole(as, userId, input) {
      const role = input?.role;
      if (!ROLES.includes(role)) throw new HttpError(400, 'invalid_role');
      if (!UUID.test(userId ?? '')) throw new HttpError(404, 'member_not_found');
      return owner(async (c) => {
        const w = await adminOf(c, as);
        const { rows } = await c.query("select role from app.tenant_members where tenant_id = $1 and user_id = $2 and status = 'active'", [w.id, userId]);
        if (!rows.length) throw new HttpError(404, 'member_not_found');
        if (rows[0].role === 'admin' && role !== 'admin') await keepAnAdmin(c, w, userId);
        await c.query('update app.tenant_members set role = $3 where tenant_id = $1 and user_id = $2', [w.id, userId, role]);
        return settings(c, w);
      });
    },

    /**
     * A member taken out of the workspace, and so out of its projects; not the last admin, and not the
     * only owner of one of its projects (another owner first).
     */
    async remove(as, userId) {
      if (!UUID.test(userId ?? '')) throw new HttpError(404, 'member_not_found');
      return owner(async (c) => {
        const w = await adminOf(c, as);
        const { rows } = await c.query("select role from app.tenant_members where tenant_id = $1 and user_id = $2 and status = 'active'", [w.id, userId]);
        if (!rows.length) throw new HttpError(404, 'member_not_found');
        if (rows[0].role === 'admin') await keepAnAdmin(c, w, userId);
        const { rows: alone } = await c.query(
          `select p.slug from app.projects p join app.project_members m on m.project_id = p.id and m.user_id = $2 and m.role = 'owner'
           where p.tenant_id = $1 and not exists (select 1 from app.project_members o where o.project_id = p.id and o.role = 'owner' and o.user_id <> $2)
           order by p.slug`,
          [w.id, userId],
        );
        if (alone.length) throw new HttpError(409, 'sole_owner', { projects: alone.map((p) => p.slug) });
        await c.query('delete from app.project_members m using app.projects p where p.id = m.project_id and p.tenant_id = $1 and m.user_id = $2', [w.id, userId]);
        await c.query('delete from app.tenant_members where tenant_id = $1 and user_id = $2', [w.id, userId]);
        return settings(c, w);
      });
    },
  };
}
