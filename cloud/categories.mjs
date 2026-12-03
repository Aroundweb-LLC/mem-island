// The categories of a project's decisions (MI-93, 059_adr_categories.sql): a tree of three levels
// that the Decisions page shows on its left as a filter of its grid, and the category each ADR is
// in. The page reads and sorts them, and so does an agent through MCP (MI-95, MI-175: list_adrs
// gives the tree, edit_adr_category changes it, update_adr puts an ADR in one); the memory, the search, Related and the assistant still show nothing of them,
// and an ADR is as it was whatever category it is in. The store takes these in (cloud/store.mjs),
// with its own transaction and checks.
import { randomUUID } from 'node:crypto';
import { HttpError, adrNumber, categoryName } from '../core/board.mjs';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// How many categories a project has: far past what a tree on the page's side is read at.
const CATEGORIES_MAX = 200;

/**
 * The store's part for the categories: `methods`, which the store gives as its own, and
 * `adrCategories`, for the page's read of a project. `run(as, work)` is the store's transaction as
 * the user, `projectBySlug` its read of a project with the caller's role, `needWrite` its check of
 * that role.
 */
export function categoryStore({ run, projectBySlug, needWrite }) {
  /** The tree, each category with the one it is under (null at the top), by name; and which each live ADR is in, by its number. */
  async function adrCategories(c, project) {
    const { rows: categories } = await c.query('select id, name, parent from app.adr_categories where project_id = $1 order by lower(name), id', [project.uuid]);
    const { rows: placed } = await c.query(
      `select x.adr, x.category from app.adr_category x join app.adrs a on a.project_id = x.project_id and a.number = x.adr
       where x.project_id = $1 and a.deleted_at is null`,
      [project.uuid],
    );
    return { categories, placed: Object.fromEntries(placed.map((r) => [r.adr, r.category])) };
  }

  async function categoryRow(c, project, categoryId, lock = false) {
    if (!UUID.test(categoryId ?? '')) throw new HttpError(404, 'category_not_found');
    const { rows } = await c.query(`select id, name, parent from app.adr_categories where project_id = $1 and id = $2${lock ? ' for update' : ''}`, [
      project.uuid,
      categoryId,
    ]);
    if (!rows.length) throw new HttpError(404, 'category_not_found');
    return rows[0];
  }

  /** The category another goes under, as the page names it: null (or "") for the top, or one of the project's. */
  async function parentOf(c, project, value) {
    if (value === null || value === undefined || value === '') return null;
    return (await categoryRow(c, project, value)).id;
  }

  /** Refused where a category of that name is under the same one already, whatever its case. */
  async function needFree(c, project, name, parent, except = null) {
    const { rows } = await c.query(
      `select 1 from app.adr_categories where project_id = $1 and parent is not distinct from $2 and lower(name) = lower($3) and id is distinct from $4`,
      [project.uuid, parent, name, except],
    );
    if (rows.length) throw new HttpError(409, 'category_exists', { name });
  }

  const methods = {
    async listAdrCategories(as, id) {
      return run(as, async (c) => adrCategories(c, await projectBySlug(c, id)));
    },

    /** A new category, at the top or under another (`parent`): no deeper than the tree goes (app.adr_categories_tree). */
    async createAdrCategory(as, id, input) {
      const name = categoryName(input?.name);
      return run(as, async (c) => {
        const project = await projectBySlug(c, id);
        needWrite(project);
        const parent = await parentOf(c, project, input?.parent);
        await needFree(c, project, name, parent);
        const { rows } = await c.query('select count(*)::int as n from app.adr_categories where project_id = $1', [project.uuid]);
        if (rows[0].n >= CATEGORIES_MAX) throw new HttpError(409, 'too_many_categories', { most: CATEGORIES_MAX });
        const category = { id: randomUUID(), name, parent };
        await c.query('insert into app.adr_categories (tenant_id, project_id, id, name, parent) values (app.tid(), $1, $2, $3, $4)', [
          project.uuid,
          category.id,
          name,
          parent,
        ]);
        return category;
      });
    },

    /** Renames a category (`name`), or moves it with what is under it (`parent`, null for the top). */
    async updateAdrCategory(as, id, categoryId, input) {
      if (!input || typeof input !== 'object' || Array.isArray(input)) throw new HttpError(400, 'invalid_body');
      const renamed = 'name' in input ? categoryName(input.name) : null;
      return run(as, async (c) => {
        const project = await projectBySlug(c, id);
        needWrite(project);
        const row = await categoryRow(c, project, categoryId, true);
        const name = renamed ?? row.name;
        const parent = 'parent' in input ? await parentOf(c, project, input.parent) : row.parent;
        if (name !== row.name || parent !== row.parent) {
          await needFree(c, project, name, parent, row.id);
          await c.query('update app.adr_categories set name = $3, parent = $4 where project_id = $1 and id = $2', [project.uuid, row.id, name, parent]);
        }
        return { id: row.id, name, parent };
      });
    },

    /**
     * Deletes a category, and loses nothing: what is under it goes up to the one it was under (or
     * to the top), and so do its ADRs (or to none). Refused where one of those under it has the
     * name of one that is there already (category_exists): one of the two is renamed first.
     */
    async deleteAdrCategory(as, id, categoryId) {
      return run(as, async (c) => {
        const project = await projectBySlug(c, id);
        needWrite(project);
        const row = await categoryRow(c, project, categoryId, true);
        const { rows: under } = await c.query('select id, name from app.adr_categories where project_id = $1 and parent = $2', [project.uuid, row.id]);
        for (const child of under) await needFree(c, project, child.name, row.parent, row.id);
        // One under it may have its own name: out of the way first, as it goes anyway.
        await c.query('update app.adr_categories set name = $3 where project_id = $1 and id = $2', [project.uuid, row.id, randomUUID()]);
        await c.query('update app.adr_categories set parent = $3 where project_id = $1 and parent = $2', [project.uuid, row.id, row.parent]);
        const moved = row.parent
          ? await c.query('update app.adr_category set category = $3 where project_id = $1 and category = $2', [project.uuid, row.id, row.parent])
          : await c.query('delete from app.adr_category where project_id = $1 and category = $2', [project.uuid, row.id]);
        await c.query('delete from app.adr_categories where project_id = $1 and id = $2', [project.uuid, row.id]);
        return { ok: true, categories: under.length, adrs: moved.rowCount };
      });
    },

    /**
     * Puts an ADR in a category (`category`, its id), or in none (null). Anyone who may write, on
     * a decided ADR too: the decision is as it was, and has no new version.
     */
    async setAdrCategory(as, id, n, input) {
      const number = adrNumber(n);
      if (!input || typeof input !== 'object' || !('category' in input)) throw new HttpError(400, 'invalid_body');
      return run(as, async (c) => {
        const project = await projectBySlug(c, id);
        needWrite(project);
        const { rows } = await c.query('select 1 from app.adrs where project_id = $1 and number = $2 and deleted_at is null', [project.uuid, number]);
        if (!rows.length) throw new HttpError(404, 'adr_not_found');
        const category = await parentOf(c, project, input.category);
        if (category) {
          await c.query(
            `insert into app.adr_category (tenant_id, project_id, adr, category) values (app.tid(), $1, $2, $3)
             on conflict (project_id, adr) do update set category = excluded.category, at = now()`,
            [project.uuid, number, category],
          );
        } else {
          await c.query('delete from app.adr_category where project_id = $1 and adr = $2', [project.uuid, number]);
        }
        return { adr: number, category };
      });
    },
  };

  return { methods, adrCategories };
}
