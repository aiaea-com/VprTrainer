import test from 'node:test';
import assert from 'node:assert/strict';
import type { TextSource, WordTaskContext } from '@vprtrainer/task-contracts';
import { words, resolveWord } from '@vprtrainer/text-source';
import { decodePayload, selectWord, moveWord, WordGesture } from '@vprtrainer/word-selection/model';

const source: TextSource = Object.freeze({ id: 'source', ownerKind: 'question', ownerId: 'question',
  text: '(17) Лиса, лиса! жёлто-зелёный а́ 𐐀 l’été.' });
const tokens = words(source);
const context: WordTaskContext = { hostVersion: 1, snapshotId: 'first', testId: 'test',
  questionId: 'question', questionTypeId: 'word-selection', sourceIds: ['source'],
  sources: [source], selectionMode: 'multiple' };

test('whole Unicode words preserve UTF-16 offsets and omit punctuation/counters', () => {
  assert.deepEqual(tokens.map(t => t.text), ['Лиса', 'лиса', 'жёлто-зелёный', 'а́', '𐐀', 'l’été']);
  for (const t of tokens) assert.equal(source.text.slice(t.startUtf16, t.startUtf16 + t.lengthUtf16), t.text);
});

test('reject partial words, split combining/surrogate units and malformed boundaries', () => {
  const combining = tokens[3], supplementary = tokens[4];
  for (const ref of [
    { ...tokens[0], lengthUtf16: 2 }, { ...combining, lengthUtf16: 1 },
    { ...supplementary, lengthUtf16: 1 }, { ...tokens[0], startUtf16: -1 },
    { ...tokens[0], lengthUtf16: NaN }, { ...tokens[0], startUtf16: 1.5 },
    { ...tokens[0], sourceId: 'foreign' }
  ]) assert.equal(resolveWord([source], ref), undefined);
  // Neither half of a ZWJ-containing grapheme may masquerade as a complete word.
  assert.deepEqual(words({ ...source, text: 'क्‍ष' }), []);
});

test('multiple selection preserves occurrence identity and duplicate no-op', () => {
  let selected = selectWord([], tokens[0], context);
  selected = selectWord(selected, tokens[0], context);
  assert.equal(selected.length, 1);
  selected = selectWord(selected, tokens[1], context);
  assert.equal(selected.length, 2);
  assert.notEqual(selected[0].startUtf16, selected[1].startUtf16);
  assert.equal(source.text, '(17) Лиса, лиса! жёлто-зелёный а́ 𐐀 l’été.');
});

test('single selection replaces while invalid/forbidden sources do not mutate work', () => {
  const selected = selectWord([tokens[0]], tokens[1], { ...context, selectionMode: 'single' });
  assert.deepEqual(selected, [{ sourceId: 'source', startUtf16: tokens[1].startUtf16, lengthUtf16: 4 }]);
  assert.deepEqual(selectWord(selected, tokens[2], { ...context, sourceIds: [] }), selected);
});

test('reordering returns new lists and preserves boundary behavior', () => {
  const selected = [tokens[0], tokens[1]];
  assert.deepEqual(moveWord(selected, 1, -1), [tokens[1], tokens[0]]);
  assert.deepEqual(selected, [tokens[0], tokens[1]]);
  assert.deepEqual(moveWord(selected, 0, -1), selected);
});

test('only local current gestures may be dropped, once', () => {
  const gesture = new WordGesture();
  const raw = gesture.begin(context, tokens[0])!;
  assert.ok(decodePayload(raw, context));
  assert.equal(new WordGesture().drop(raw, context), undefined);
  assert.equal(gesture.drop(raw, { ...context, snapshotId: 'new-load' }), undefined);
  const fresh = gesture.begin(context, tokens[0])!;
  assert.ok(gesture.drop(fresh, context));
  assert.equal(gesture.drop(fresh, context), undefined);
});

test('foreign identities, wrong versions, fields, source spans and external HTML are rejected', () => {
  const gesture = new WordGesture();
  const raw = gesture.begin(context, tokens[0])!;
  const good = JSON.parse(raw);
  const bad = [null, [], { ...good, version: 2 }, { ...good, questionId: 'other' },
    { ...good, testId: 'other' }, { ...good, questionTypeId: 'other' },
    { ...good, startUtf16: 0 }, { ...good, sourceId: 'other' }, { ...good, extra: true }];
  for (const value of bad) assert.equal(decodePayload(JSON.stringify(value), context), undefined);
  assert.equal(decodePayload('<b>Лиса</b>', context), undefined);
  assert.equal(decodePayload('x'.repeat(1025), context), undefined);
  gesture.cancel();
  assert.equal(gesture.drop(raw, context), undefined);
});
