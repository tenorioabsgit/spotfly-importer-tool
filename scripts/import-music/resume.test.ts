import test from 'node:test';
import assert from 'node:assert/strict';
import { fetchJamendo } from './sources/jamendo';
import { canAdvance } from './utils';

process.env.JAMENDO_CLIENT_ID = 'test';
const saved = { genreIndex: 10, sortIndex: 2, globalOffset: 5000, lastRun: '', removed: ['jamendo-9'] };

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

test('the next position is proposed, the current one is left alone', async () => {
  jamendoAnswers(200);
  const r = await fetchJamendo(saved);
  assert.deepEqual(r.errors, []);
  assert.equal(saved.genreIndex, 10);
  assert.equal(r.next!.genreIndex, 2);
  assert.equal(r.next!.globalOffset, 0); // short page = end of the catalogue, start over
  assert.deepEqual(r.next!.removed, ['jamendo-9']);
});

test('a Jamendo failure is reported so the position is kept', async () => {
  jamendoAnswers(503);
  const r = await fetchJamendo(saved);
  assert.ok(r.errors.some((e) => e.includes('global offset')));
});
