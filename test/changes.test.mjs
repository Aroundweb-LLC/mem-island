// What changed while an agent works, through MCP (ADR-29, MI-156): the `changes` note on a
// response, and the `changes` tool. The feed itself (cloud/changes.mjs) needs Postgres: its tests
// are in test/cloud.test.mjs.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { handleMcp } from '../cloud/mcp.mjs';

const APP = 'https://mem-island.test';
const agent = { harness: 'h', model: 'm', session: 'mi-12' };

describe('the changes of a session through MCP (ADR-29)', () => {
  const asked = [];
  let pending = [];
  const store = {
    getProject: async () => ({
      project: { id: 'aegis', name: 'Aegis', description: '', prefix: 'AE', role: 'owner', tags: [], columns: [{ id: 'todo', label: 'To do' }] },
      cards: [{ key: 'AE-1', title: 'First', status: 'todo', tag: '', group: '', order: 1000, body: '', problems: [], extra: {} }],
    }),
    sessionChanges: async (_as, project, session, { limit }) => {
      asked.push({ project, session, limit });
      const changes = pending.slice(0, limit);
      const more = pending.length - changes.length;
      pending = pending.slice(changes.length);
      return { changes, more };
    },
  };
  const call = async (name, args, context = {}) => {
    const res = await handleMcp(
      new Request(`${APP}/mcp`, { method: 'POST', body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }) }),
      { store, as: () => ({}), ...context },
    );
    return (await res.json()).result;
  };
  const line = (n) => ({ at: `2026-11-28T10:00:0${n % 10}.000Z`, key: `AE-${n}`, line: `AE-${n} moved to done by Ann` });

  test('a response carries them only when there are some, after its own answer', async () => {
    let res = await call('get_board', { project: 'aegis', agent });
    assert.equal(res.content.length, 1, 'nothing changed: nothing more');
    assert.equal(res.structuredContent.changes, undefined);

    pending = [line(1), { at: '2026-11-28T10:00:02.000Z', key: 'ADR-3', line: 'ADR-3 accepted by Ann' }];
    res = await call('get_board', { project: 'aegis', agent });
    assert.equal(JSON.parse(res.content[0].text).project.id, 'aegis', 'the answer first, as it was');
    assert.equal(
      res.content[1].text,
      'Changes since your last call, which concern your session (read what they name before you go on):\n- AE-1 moved to done by Ann\n- ADR-3 accepted by Ann',
    );
    assert.deepEqual(res.structuredContent.changes.items.map((c) => c.key), ['AE-1', 'ADR-3']);
    assert.deepEqual(asked.at(-1), { project: 'aegis', session: 'mi-12', limit: 10 });

    // Past ten lines, the rest are counted, and the tool gives them.
    pending = Array.from({ length: 13 }, (_, n) => line(n + 1));
    res = await call('get_board', { project: 'aegis', agent });
    assert.equal(res.structuredContent.changes.items.length, 10);
    assert.equal(res.structuredContent.changes.more, 3);
    assert.match(res.content[1].text, /\n\(and 3 more: call changes\)$/);
    res = await call('changes', { project: 'aegis', agent });
    assert.deepEqual(JSON.parse(res.content[0].text).changes.map((c) => c.key), ['AE-11', 'AE-12', 'AE-13']);
    assert.equal(res.content.length, 1, 'the tool carries no note of its own');
    assert.equal(asked.at(-1).limit, 100);
  });

  test('none without a session or a project, nor for a token that only reads', async () => {
    pending = [line(1)];
    const before = asked.length;
    assert.equal((await call('get_board', { project: 'aegis' })).content.length, 1, 'no session named');
    assert.equal((await call('get_board', { project: 'aegis', agent }, { readOnly: true })).content.length, 1, 'its cursor cannot move');
    assert.equal(asked.length, before);
    assert.match((await call('changes', { project: 'aegis', agent }, { readOnly: true })).content[0].text, /can only read the board/);
    // A feed that fails leaves the answer as it is.
    const failing = { ...store, sessionChanges: async () => { throw new Error('down'); } };
    assert.equal((await call('get_board', { project: 'aegis', agent }, { store: failing })).content.length, 1);
    pending = [];
  });
});
