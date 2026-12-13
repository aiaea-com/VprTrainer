import type { CompleteTest, SectionTest } from '@vprtrainer/task-contracts';
import { admitSectionTest } from './section-test.ts';
import { fetchApi } from './transport.ts';

const encoder = new TextEncoder();
const idPattern = /^[a-z0-9][a-z0-9-]{0,63}$/;
function requireValue(condition: unknown): asserts condition { if (!condition) throw new Error('Некорректный формат теста.'); }
function object(value: unknown, fields: readonly string[]): Record<string, unknown> {
  requireValue(value && typeof value === 'object' && !Array.isArray(value));
  const record = value as Record<string, unknown>;
  requireValue(Object.keys(record).sort().join(',') === [...fields].sort().join(',')); return record;
}
function text(value: unknown, max = 65536): asserts value is string {
  requireValue(typeof value === 'string' && value.length > 0 && encoder.encode(value).length <= max);
}
function id(value: unknown): asserts value is string { requireValue(typeof value === 'string' && idPattern.exec(value)?.[0] === value); }
function list(value: unknown, max: number): unknown[] { requireValue(Array.isArray(value) && value.length <= max); return value; }
function unique(rows: readonly Record<string, unknown>[]) { requireValue(new Set(rows.map(r => r.id)).size === rows.length); }
function integer(value: unknown): asserts value is number { requireValue(Number.isSafeInteger(value) && Number(value) > 0); }
const fields: Record<string, string[]> = {
  'word-selection': ['sourceIds', 'selectionMode'], 'word-stress': ['words'],
  'free-text': ['label', 'prefix'], outline: ['labels'],
  'morpheme-analysis': ['sourceIds', 'targetDiagramMarkdown'],
  'noun-analysis': ['sourceIds'], 'adjective-pairs': ['sourceIds'],
};
const capabilities = new Set(['large-screen', 'keyboard', 'mouse', 'word-drag']);

export function admitTest(value: unknown): CompleteTest {
  requireValue(encoder.encode(JSON.stringify(value)).length <= 2 * 1024 * 1024);
  const item = object(value, ['schemaVersion', 'test', 'categories', 'questionTypes', 'contexts', 'textSources', 'questions']);
  requireValue(item.schemaVersion === 1);
  const test = object(item.test, ['id', 'title', 'educationSystem', 'grade', 'subject', 'language']);
  id(test.id); integer(test.grade);
  for (const key of ['title', 'educationSystem', 'subject', 'language']) text(test[key]);
  const categories = list(item.categories, 256).map(v => {
    const c = object(v, ['id', 'name', 'operation']); id(c.id); text(c.name); text(c.operation); return c;
  }); unique(categories);
  const types = list(item.questionTypes, 256).map(v => {
    const t = object(v, ['id', 'name', 'interactionKind', 'requiredCapabilities']); id(t.id); text(t.name);
    requireValue(typeof t.interactionKind === 'string' && Object.hasOwn(fields, t.interactionKind));
    const caps = list(t.requiredCapabilities, 4); requireValue(caps.length && new Set(caps).size === caps.length && caps.every(c => typeof c === 'string' && capabilities.has(c)));
    requireValue(['large-screen', 'keyboard', 'mouse'].every(c => caps.includes(c)));
    if (['word-selection', 'morpheme-analysis', 'noun-analysis', 'adjective-pairs'].includes(t.interactionKind)) requireValue(caps.includes('word-drag'));
    return t;
  }); unique(types);
  const contexts = list(item.contexts, 64).map(v => {
    const c = object(v, ['id', 'title', 'bodyMarkdown']); id(c.id); text(c.bodyMarkdown);
    if (c.title !== null) text(c.title); return c;
  }); unique(contexts);
  const sources = list(item.textSources, 4096).map(v => {
    const s = object(v, ['id', 'ownerKind', 'ownerId', 'sentenceNumber', 'text']);
    id(s.id); id(s.ownerId); text(s.text); requireValue(s.ownerKind === 'question' || s.ownerKind === 'context');
    if (s.sentenceNumber !== null) integer(s.sentenceNumber); return s;
  }); unique(sources);
  const questions = list(item.questions, 256).map(v => {
    const q = object(v, ['id', 'number', 'categoryId', 'questionTypeId', 'promptMarkdown', 'showContext', 'contextId', 'config']);
    id(q.id); integer(q.number); id(q.categoryId); id(q.questionTypeId); text(q.promptMarkdown, 16384);
    requireValue(categories.some(c => c.id === q.categoryId));
    requireValue(typeof q.showContext === 'boolean');
    requireValue(q.showContext ? contexts.some(c => c.id === q.contextId) : q.contextId === null);
    const type = types.find(t => t.id === q.questionTypeId); requireValue(type);
    const kind = type.interactionKind as string;
    const config = object(q.config, fields[kind]); requireValue(encoder.encode(JSON.stringify(config)).length <= 16384);
    if (Object.hasOwn(config, 'sourceIds')) {
      const ids = list(config.sourceIds, 4096); requireValue(ids.length && new Set(ids).size === ids.length);
      for (const sourceId of ids) {
        id(sourceId); const s = sources.find(s => s.id === sourceId); requireValue(s);
        requireValue(s.ownerKind === 'question' ? s.ownerId === q.id : q.showContext && s.ownerId === q.contextId);
      }
    }
    if (kind === 'word-selection') requireValue(config.selectionMode === 'single' || config.selectionMode === 'multiple');
    if (kind === 'free-text') { text(config.label); requireValue(config.prefix === null || typeof config.prefix === 'string'); }
    if (kind === 'outline') { const labels = list(config.labels, 3); requireValue(labels.length === 3); labels.forEach(v => text(v)); }
    if (kind === 'morpheme-analysis') requireValue(config.targetDiagramMarkdown === null || typeof config.targetDiagramMarkdown === 'string');
    if (kind === 'word-stress') {
      const words = list(config.words, 256).map(v => {
        const w = object(v, ['id', 'text']); id(w.id); text(w.text);
        requireValue(/^[\p{L}\p{M}]+$/u.test(w.text) && /[аеёиоуыэюя]/iu.test(w.text)); return w;
      }); requireValue(words.length); unique(words);
    }
    return q;
  }); unique(questions);
  requireValue(questions.length && new Set(questions.map(q => q.number)).size === questions.length);
  requireValue(questions.every((q, i) => i === 0 || Number(q.number) > Number(questions[i - 1].number)));
  const sentences = new Set<string>();
  for (const source of sources) {
    if (source.ownerKind === 'question') requireValue(questions.some(q => q.id === source.ownerId));
    else {
      const context = contexts.find(c => c.id === source.ownerId); requireValue(context);
      requireValue((context.bodyMarkdown as string).includes(source.text as string));
    }
    if (source.sentenceNumber !== null) {
      const key = `${source.ownerKind}/${source.ownerId}/${source.sentenceNumber}`;
      requireValue(!sentences.has(key)); sentences.add(key);
    }
  }
  // All wire objects were validated above; normalize nullable sentence number to the module contract.
  const result = value as CompleteTest;
  return Object.freeze({ ...result, textSources: result.textSources.map(s => {
    const { sentenceNumber, ...rest } = s;
    return sentenceNumber == null ? rest : { ...rest, sentenceNumber };
  }) });
}

export async function fetchTest(testId: string, signal: AbortSignal): Promise<CompleteTest> {
  const result = await fetchVariant(testId, signal);
  requireValue(result.schemaVersion === 1); return result;
}
export async function fetchVariant(testId: string, signal: AbortSignal): Promise<CompleteTest | SectionTest> {
  id(testId);
  const response = await fetchApi(`/api/tests/${encodeURIComponent(testId)}`, {
    signal, cache: 'no-store', credentials: 'omit', redirect: 'error', headers: { Accept: 'application/json' },
  });
  if (!response.ok) throw new Error(response.status === 503 ? 'Тест пока недоступен. Попробуйте ещё раз.' : `Не удалось загрузить тест (${response.status}).`);
  requireValue(response.headers.get('content-type')?.split(';')[0].trim() === 'application/json');
  requireValue(response.body);
  const reader = response.body.getReader(); const chunks: Uint8Array[] = []; let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read(); if (done) break;
      size += value.byteLength; requireValue(size <= 2 * 1024 * 1024); chunks.push(value);
    }
  } finally { await reader.cancel(); reader.releaseLock(); }
  const bytes = new Uint8Array(size); let position = 0;
  for (const chunk of chunks) { bytes.set(chunk, position); position += chunk.length; }
  const value = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  const result = value?.schemaVersion === 2 ? admitSectionTest(value) : admitTest(value);
  requireValue(result.test.id === testId); return result;
}
