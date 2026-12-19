import test from 'node:test';
import assert from 'node:assert/strict';
import { fetchJamendo } from './sources/jamendo';
import { StorageUnavailableError, transferToStorage } from './storage';
import { canAdvance } from './utils';

process.env.JAMENDO_CLIENT_ID = 'test';
const saved = { genre_index: 10, sort_index: 2, global_offset: 5000, last_run: '' };

function stateClient(row: unknown, loadError: unknown = null) {
  const writes: any[] = [];
  const client: any = {
    from: () => ({
      select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: row, error: loadError }) }) }),
      upsert: async (v: unknown) => (writes.push(v), { error: null }),
    }),
  };
  return { client, writes };
}
const jamendoAnswers = (status: number) => {
  globalThis.fetch = (async () =>
    new Response(JSON.stringify({ headers: { status: '', code: 0, results_count: 0 }, results: [] }), {
      status,
    })) as typeof fetch;
};

test('position moves on only when nothing was left behind', () => {
  const ok = { stoppedEarly: false, serverFailures: 0, sourceErrors: 0 };
  assert.equal(canAdvance(ok), true);
  assert.equal(canAdvance({ ...ok, stoppedEarly: true }), false);
  assert.equal(canAdvance({ ...ok, serverFailures: 1 }), false);
  assert.equal(canAdvance({ ...ok, sourceErrors: 1 }), false);
});

test('fetching does not save the position; commit does', async () => {
  jamendoAnswers(200);
  const { client, writes } = stateClient(saved);
  const r = await fetchJamendo(client);
  assert.deepEqual(r.errors, []);
  assert.equal(writes.length, 0);
  await r.commit!();
  assert.equal(writes.length, 1);
  assert.equal(writes[0].genre_index, 2);
  assert.equal(writes[0].global_offset, 0); // short page = end of the catalogue, start over
});

test('an unreadable position aborts instead of restarting from zero', async () => {
  jamendoAnswers(200);
  await assert.rejects(fetchJamendo(stateClient(null, { message: 'down' }).client), /import state/);
});

test('a Jamendo failure is reported so the position is kept', async () => {
  jamendoAnswers(503);
  const r = await fetchJamendo(stateClient(saved).client);
  assert.ok(r.errors.some((e) => e.includes('global offset')));
});

test('server failure throws, a rejected file is skipped', async () => {
  globalThis.fetch = (async () => new Response('x')) as typeof fetch;
  const storage = (status: number): any => ({
    storage: { from: () => ({ upload: async () => ({ error: { message: 'no', status } }) }) },
  });
  const run = (s: number) => transferToStorage(storage(s), 'audio', 'http://x', 'a.mp3', 'audio/mpeg');
  await assert.rejects(run(502), StorageUnavailableError);
  await assert.rejects(run(0), StorageUnavailableError);
  assert.equal(await run(413), null);
});
