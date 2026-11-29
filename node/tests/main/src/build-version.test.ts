import test from 'node:test';
import assert from 'node:assert/strict';
import { createSpaVersionMonitor } from '../../../shells/main/src/build-version.ts';

const commit = '1'.repeat(40), next = '2'.repeat(40);
const response = (tag: string, status = 200) => new Response(null, { status, headers: { ETag: tag } });
function storage() {
  const values = new Map<string, string>();
  return { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => { values.set(key, value); } };
}

test('startup HEAD bypasses cache, bounds time and ignores malformed/error/network responses', async () => {
  for (const [etag, expected, reloads] of [[`"${commit}"`, 'current', 0], [`"${next}"`, 'available', 1], ['W/"' + commit + '"', 'unknown', 0], ['"' + '1'.repeat(64) + '"', 'unknown', 0], ['', 'unknown', 0]]) {
    let status = '', count = 0;
    const request: typeof fetch = async (url, init) => {
      assert.equal(url, '/index.html'); assert.equal(init?.method, 'HEAD'); assert.equal(init?.cache, 'no-store'); assert.ok(init?.signal instanceof AbortSignal);
      return response(String(etag));
    };
    await createSpaVersionMonitor(commit, value => { status = value; }, () => { count++; }, storage(), request).check();
    assert.equal(status, expected); assert.equal(count, reloads);
  }
  for (const request of [async () => { throw new Error('offline'); }, async () => response(`"${next}"`, 503)]) {
    const statuses: string[] = []; let reloads = 0;
    await createSpaVersionMonitor(commit, status => statuses.push(status), () => { reloads++; }, storage(), request).check();
    assert.deepEqual(statuses, ['unknown']); assert.equal(reloads, 0);
  }
});

test('API error responses detect updates; reload guard survives page loads and bounds alternating versions', () => {
  const saved = storage(); let reloads = 0, time = 100000;
  const make = () => createSpaVersionMonitor(commit, () => {}, () => { reloads++; }, saved, fetch, () => time);
  make().observe(response(`"${next}"`, 503)); assert.equal(reloads, 1);
  make().observe(response(`"${next}"`)); assert.equal(reloads, 1);
  make().observe(response(`"${'3'.repeat(40)}"`)); assert.equal(reloads, 1);
  time += 60001; make().observe(response(`"${'3'.repeat(40)}"`)); assert.equal(reloads, 2);
  time += 60001; make().observe(response(`"${next}"`)); assert.equal(reloads, 2);
  make().observe(response('invalid')); make().observe(response(`"${commit}"`)); assert.equal(reloads, 2);
});

test('blocked guard storage prevents automatic reload', () => {
  let reloads = 0;
  const monitor = createSpaVersionMonitor(commit, () => {}, () => { reloads++; }, { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); } });
  monitor.observe(response(`"${next}"`)); assert.equal(reloads, 0);
});

test('a later API observation supersedes a pending startup response', async () => {
  let resolve!: (value: Response) => void;
  const statuses: string[] = []; let reloads = 0;
  const monitor = createSpaVersionMonitor(commit, status => statuses.push(status), () => { reloads++; }, storage(), () => new Promise(done => { resolve = done; }));
  const pending = monitor.check(); monitor.observe(response(`"${next}"`));
  resolve(response(`"${commit}"`)); await pending;
  assert.deepEqual(statuses, ['available']); assert.equal(reloads, 1);
});
