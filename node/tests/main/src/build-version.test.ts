import test from 'node:test';
import assert from 'node:assert/strict';
import { checkSpaVersion } from '../../../shells/main/src/build-version.ts';

test('startup HEAD compares full strong commit ETag, bypasses cache and bounds request', async () => {
  const commit = '1'.repeat(40);
  for (const [etag, expected] of [[`"${commit}"`, 'current'], [`"${'2'.repeat(40)}"`, 'available'], ['W/"' + commit + '"', 'unknown'], ['"' + '1'.repeat(64) + '"', 'unknown'], ['', 'unknown']]) {
    const request: typeof fetch = async (url, init) => {
      assert.equal(url, '/index.html'); assert.equal(init?.method, 'HEAD'); assert.equal(init?.cache, 'no-store');
      assert.ok(init?.signal instanceof AbortSignal);
      return new Response(null, { headers: { ETag: etag } });
    };
    assert.equal(await checkSpaVersion(commit, request), expected);
  }
  assert.equal(await checkSpaVersion(commit, async () => { throw new Error('offline'); }), 'unknown');
  assert.equal(await checkSpaVersion(commit, async () => new Response(null, { status: 503 })), 'unknown');
});
