import test from 'node:test';
import assert from 'node:assert/strict';
import { admitTest, fetchTest } from '@vprtrainer/main/api';
import { TestStore } from '@vprtrainer/main/state';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

function wire(title = 'Synthetic test') {
  return { schemaVersion: 1, test: { id: 'demo', title, educationSystem: 'development', grade: 4, subject: 'Russian', language: 'ru' },
    categories: [{ id: 'language', name: 'Language', operation: 'Practice' }],
    questionTypes: [{ id: 'text', name: 'Text', interactionKind: 'free-text', requiredCapabilities: ['large-screen', 'keyboard', 'mouse'] }],
    contexts: [], textSources: [], questions: [{ id: 'q1', number: 1, categoryId: 'language', questionTypeId: 'text', promptMarkdown: 'Work', showContext: false, contextId: null, config: { label: 'Work', prefix: null } }] };
}
const response = (title: string) => new Response(JSON.stringify(wire(title)), { headers: { 'Content-Type': 'application/json; charset=utf-8' } });

test('payload source guard fails closed on Git errors and trusts only the exact checkout', () => {
  const source = readFileSync(new URL('../../../../tools/publish-payload.sh', import.meta.url), 'utf8');
  assert.ok(source.includes('status=$(git -c safe.directory="$root" status'));
  assert.ok(source.includes('[[ -z "$status" ]]'));
  assert.ok(source.includes('$commit == "$GITHUB_SHA"'));
  assert.ok(!source.includes('safe.directory="*"'));
  assert.ok(source.includes('mkdir "$payload/fullchain"'));
  assert.ok(source.includes('cp node/shells/fullchain/fullchain.mjs node/shells/fullchain/aiaea-development-ca.pem "$payload/fullchain/"'));
  assert.ok(source.indexOf('mkdir "$payload/fullchain"') < source.indexOf('files={'));
});

test('publisher binds trusted source routes and main tag, refuses overwrite and verifies approved content', () => {
  const source = readFileSync(new URL('../../../../tools/publish-artifact.sh', import.meta.url), 'utf8');
  assert.ok(source.includes('GITHUB_EVENT_NAME:-} == push'));
  assert.ok(source.includes('refs/heads/*|refs/pull/*)'));
  assert.ok(source.includes('GITHUB_EVENT_NAME:-} == pull_request'));
  assert.ok(!source.includes('workflow_dispatch'));
  assert.ok(source.indexOf('refs/heads/main)') < source.indexOf('refs/heads/*|refs/pull/*)'));
  assert.ok(source.includes('repository=raw-temp-hosted'));
  assert.ok(source.includes('repository=raw-dev-hosted'));
  assert.ok(source.includes('repository=raw-prod-hosted'));
  assert.ok(source.includes('refs/tags/*)'));
  assert.ok(source.includes('version=${GITHUB_REF#refs/tags/}'));
  assert.ok(source.includes('version=${version#v}'));
  assert.ok(source.includes('0.1.2-dev%2B'));
  assert.ok(source.includes('0.1.2-feature%2B'));
  const workflow = readFileSync(new URL('../../../../.github/workflows/qualify.yml', import.meta.url), 'utf8');
  const qualifier = readFileSync(new URL('../../../../tools/ci-qualify.sh', import.meta.url), 'utf8');
  assert.ok(workflow.includes("tags: ['**']"));
  assert.ok(workflow.includes('pull_request:'));
  assert.ok(workflow.includes('image: darthjurassic/sdk:0.2.1'));
  assert.ok(!qualifier.includes('nodejs.org/dist'));
  assert.ok(!qualifier.includes('playwright install'));
  assert.ok(source.includes('rev-parse refs/remotes/origin/main'));
  assert.ok(source.includes("manifest['contentProfile']=='authored-eight'"));
  assert.ok(source.includes('[[ $status == 404 ]]'));
  assert.ok(source.includes('manifest[\'sourceCommit\']==os.environ[\'GITHUB_SHA\']'));
  assert.ok(source.includes('file.touch(mode=0o600)'));
  assert.ok(source.includes('anonymousReadVerified'));
  assert.ok(!source.includes('--retry'));
});

test('admission accepts a complete item and enforces exact UTF-8 prompt boundary', () => {
  const item = wire(); item.questions[0].promptMarkdown = 'я'.repeat(8192);
  assert.equal(admitTest(item).questions.length, 1);
  item.questions[0].promptMarkdown += 'я'; assert.throws(() => admitTest(item));
  for (const id of ['Demo', 'demo_test', 'demo\n', '../demo']) {
    const invalid = wire(); invalid.test.id = id; assert.throws(() => admitTest(invalid));
  }
});

test('publisher refuses unsupported refs and manual publication before artifact/network action', () => {
  const script = fileURLToPath(new URL('../../../../tools/publish-artifact.sh', import.meta.url));
  for (const [ref, event] of [['refs/other/unselected', 'push'], ['refs/tags/v0.1.3', 'workflow_dispatch'], ['refs/tags/v0.1.2', 'workflow_dispatch']]) {
    const result = spawnSync('bash', [script, '/nonexistent-unpublished-archive'], { encoding: 'utf8', env: {
      PATH: process.env.PATH, GITHUB_REPOSITORY: 'aiaea-com/VprTrainer', GITHUB_REF: ref, GITHUB_EVENT_NAME: event,
    } });
    assert.notEqual(result.status, 0); assert.equal(result.error, undefined);
    assert.ok(!result.stdout.includes('Verified artifact:'));
    assert.ok(!result.stderr.includes('curl:')); // no credentials, archive or transport reached
  }
});

test('generation cancellation ignores stale successful responses and starts fresh work', async () => {
  const original = globalThis.fetch;
  let resolveOld: (value: Response) => void = () => { throw new Error('missing old request'); };
  let calls = 0;
  globalThis.fetch = async (_input, init) => {
    assert.equal(init?.credentials, 'omit'); assert.equal(init?.cache, 'no-store'); assert.equal(init?.redirect, 'error');
    calls++;
    return calls === 1 ? new Promise<Response>(resolve => { resolveOld = resolve; }) : response('New generation');
  };
  try {
    const store = new TestStore();
    const old = store.load(); const oldController = store.controller;
    await store.load(); assert.equal(oldController?.signal.aborted, true);
    resolveOld(response('Obsolete generation')); await old;
    assert.equal(store.item?.test.title, 'New generation'); assert.equal(store.phase, 'ready');
    store.change('q1', { ...store.work.get('q1')!, text: 'temporary answer' });
    assert.equal(store.work.get('q1')?.text, 'temporary answer');
    await store.load(); assert.equal(store.work.get('q1')?.text, '');
  } finally { globalThis.fetch = original; }
});

test('loading failure is not ready; retry is explicit', async () => {
  const original = globalThis.fetch; let calls = 0;
  globalThis.fetch = async () => { calls++; return new Response('{}', { status: 503 }); };
  try {
    const store = new TestStore(); await store.load();
    assert.equal(store.phase, 'error'); assert.equal(store.item, null); assert.equal(store.work.size, 0); assert.equal(calls, 1);
  } finally { globalThis.fetch = original; }
});

test('wrong media, wrong test identity and over-limit streamed response fail admission', async () => {
  const original = globalThis.fetch;
  try {
    globalThis.fetch = async () => new Response('<html/>', { headers: { 'Content-Type': 'text/html' } });
    await assert.rejects(fetchTest('demo', new AbortController().signal));
    globalThis.fetch = async () => response('Other test');
    await assert.rejects(fetchTest('unknown', new AbortController().signal));
    globalThis.fetch = async () => new Response(new Uint8Array(2 * 1024 * 1024 + 1), { headers: { 'Content-Type': 'application/json' } });
    await assert.rejects(fetchTest('demo', new AbortController().signal));
  } finally { globalThis.fetch = original; }
});
