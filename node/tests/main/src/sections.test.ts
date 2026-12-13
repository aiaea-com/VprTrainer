import { test } from 'node:test';
import assert from 'node:assert/strict';
import { admitSectionTest, admitEvaluation } from '@vprtrainer/main/sections-api';
import { readScreenLayout } from '@vprtrainer/main/screen-layout';

const fixture = () => ({
  schemaVersion: 2, test: { id: 'fixture', title: 'Тест', educationSystem: 'practice', grade: 4, subject: 'Русский язык', language: 'ru' },
  categories: [], contexts: [], textSources: [], definitionRevision: 'a'.repeat(64), assessment: { durationSeconds: 2700 },
  tasks: [{ id: 'q1', number: 1, sections: ['Выбери ответ.', { type: 'selection', count: 1, options: { a: 'Один', b: 'Два' } }] }],
});
test('section presentation admits only known public arguments and never private grading rules', () => {
  assert.equal(admitSectionTest(fixture()).tasks.length, 1);
  for (const field of ['validation', 'scoring', 'answer', 'awards', 'when']) {
    const value = fixture(); Object.assign(value.tasks[0].sections[1], { [field]: { value: 'a' } });
    assert.throws(() => admitSectionTest(value));
  }
  for (const change of [
    (v: any) => { v.schemaVersion = 1; },
    (v: any) => { v.assessment.durationSeconds = 0; },
    (v: any) => { v.tasks[0].sections[1].count = 0; },
    (v: any) => { v.tasks[0].sections[1].type = 'unknown'; },
    (v: any) => { v.tasks[0].context = 'absent'; },
    (v: any) => { v.tasks.push(structuredClone(v.tasks[0])); },
  ]) { const value = fixture(); change(value); assert.throws(() => admitSectionTest(value)); }
});

test('evaluation admission requires complete task/path coverage and matching snapshot identity, not a plausible mark', () => {
  const item = admitSectionTest(fixture());
  const request = { schemaVersion: 2 as const, definitionRevision: item.definitionRevision, requestId: 'snapshot-1', answers: [] };
  const result = {
    schemaVersion: 2, testId: 'fixture', definitionRevision: item.definitionRevision, requestId: 'snapshot-1',
    earned: '1', maximum: '1', mark: 5,
    tasks: [{ id: 'q1', baseAward: '1', earned: '1', maximum: '1', status: 'correct', deductions: [],
      checks: [{ path: [1, 'value'], inputState: 'present', earned: '1', maximum: '1', status: 'correct', diagnostics: [] }] }],
  };
  assert.equal(admitEvaluation(result, item, request).mark, 5);
  for (const change of [
    (v: any) => { v.requestId = 'old'; },
    (v: any) => { v.testId = 'other'; },
    (v: any) => { v.definitionRevision = 'b'.repeat(64); },
    (v: any) => { v.tasks[0].checks = []; },
    (v: any) => { v.tasks[0].checks[0].path = [0, 'value']; },
    (v: any) => { v.tasks[0].checks[0].expected = 'a'; },
    (v: any) => { v.mark = 0; },
  ]) { const value = structuredClone(result); change(value); assert.throws(() => admitEvaluation(value, item, request)); }
});

test('mobile direction reads physical screen/rotation, never keyboard-resized viewport; equal sides stay horizontal', () => {
  const old = new Map<string, PropertyDescriptor | undefined>();
  for (const name of ['matchMedia', 'navigator', 'screen', 'innerWidth', 'innerHeight']) old.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
  let width = 390, height = 850, type: string | undefined = 'portrait-primary';
  try {
    Object.defineProperties(globalThis, {
      matchMedia: { configurable: true, value: () => ({ matches: true }) },
      navigator: { configurable: true, value: { maxTouchPoints: 1 } },
      screen: { configurable: true, value: { get width() { return width; }, get height() { return height; }, orientation: { get type() { return type; } } } },
      innerWidth: { configurable: true, value: 850 }, innerHeight: { configurable: true, value: 200 },
    });
    assert.deepEqual(readScreenLayout(), { mobile: true, vertical: true });
    type = 'landscape-primary'; assert.deepEqual(readScreenLayout(), { mobile: true, vertical: false });
    width = height = 500; assert.equal(readScreenLayout().vertical, false);
    width = height = 0; type = undefined;
    assert.equal(readScreenLayout({ mobile: true, vertical: false }).vertical, false);
  } finally {
    for (const [name, descriptor] of old) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor); else Reflect.deleteProperty(globalThis, name);
    }
  }
});
