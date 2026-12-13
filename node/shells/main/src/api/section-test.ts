import type { AnswerPath, EvaluationRequest, EvaluationResult, SectionTest } from '@vprtrainer/task-contracts';
import { pathKey, taskInputs } from '@vprtrainer/task-contracts';
import { fetchApi } from './transport.ts';

const encoder = new TextEncoder();
const id = /^[a-z0-9][a-z0-9-]{0,63}$/;
const revision = /^[a-f0-9]{64}$/;
const quantity = /^(?:0|[1-9]\d*)(?:\.\d{0,5}[1-9])?$/;
function requireValue(ok: unknown): asserts ok { if (!ok) throw new Error('Некорректный ответ сервера.'); }
function object(value: unknown, required: string[], optional: string[] = []): Record<string, unknown> {
  requireValue(value && typeof value === 'object' && !Array.isArray(value));
  const result = value as Record<string, unknown>;
  requireValue(required.every(key => Object.hasOwn(result, key)) && Object.keys(result).every(key => [...required, ...optional].includes(key)));
  return result;
}
function text(value: unknown, max = 65536): asserts value is string {
  requireValue(typeof value === 'string' && value.length > 0 && encoder.encode(value).length <= max);
}
function identifier(value: unknown): asserts value is string { text(value, 64); requireValue(id.exec(value)?.[0] === value); }
function list(value: unknown, max: number): unknown[] { requireValue(Array.isArray(value) && value.length <= max); return value; }
function integer(value: unknown): asserts value is number { requireValue(Number.isSafeInteger(value) && Number(value) > 0); }
function unique(values: unknown[]) { requireValue(new Set(values).size === values.length); }
function input(value: unknown, part = false): void {
  const section = object(value, ['type'], ['key', 'label', 'prefix', 'text', 'parts', 'options', 'count']);
  if (part) identifier(section.key); else requireValue(!Object.hasOwn(section, 'key'));
  for (const key of ['label', 'prefix']) if (section[key] !== undefined) text(section[key]);
  switch (section.type) {
    case 'selection': {
      requireValue(section.text === undefined && section.parts === undefined);
      const options = section.options;
      requireValue(options && typeof options === 'object' && !Array.isArray(options));
      const entries = Object.entries(options); requireValue(entries.length > 0 && entries.length <= 256);
      entries.forEach(([key, value]) => { identifier(key); text(value); });
      integer(section.count); requireValue(section.count <= entries.length); break;
    }
    case 'ru-word':
      requireValue(section.prefix === undefined && section.options === undefined && section.count === undefined);
      if (section.text !== undefined) {
        text(section.text, 4096); requireValue(section.parts === undefined && /^[\p{L}\p{M}]+$/u.test(section.text));
        requireValue(/[аеёиоуыэюя]/iu.test(section.text));
      } else {
        const parts = list(section.parts, 32); requireValue(parts.length > 0);
        parts.forEach(value => {
          const p = object(value, ['type'], ['length']); requireValue(['prefix', 'root', 'suffix', 'ending'].includes(String(p.type)));
          if (p.length !== undefined) integer(p.length);
        });
      } break;
    case 'string': case 'text-input': case 'word': case 'string-collection':
      requireValue(['text', 'parts', 'options', 'count'].every(key => section[key] === undefined)); break;
    default: requireValue(false);
  }
}
export function admitSectionTest(value: unknown): SectionTest {
  const root = object(value, ['schemaVersion', 'test', 'categories', 'contexts', 'textSources', 'definitionRevision', 'assessment', 'tasks']);
  requireValue(root.schemaVersion === 2); text(root.definitionRevision); requireValue(revision.exec(root.definitionRevision)?.[0] === root.definitionRevision);
  const test = object(root.test, ['id', 'title', 'educationSystem', 'grade', 'subject', 'language']);
  identifier(test.id); integer(test.grade); ['title', 'educationSystem', 'subject', 'language'].forEach(key => text(test[key]));
  const assessment = object(root.assessment, ['durationSeconds']); requireValue(assessment.durationSeconds === 2700);
  const categories = list(root.categories, 256).map(value => {
    const category = object(value, ['id', 'name', 'operation']); identifier(category.id); text(category.name); text(category.operation); return category;
  }); unique(categories.map(c => c.id));
  const contexts = list(root.contexts, 64).map(value => {
    const context = object(value, ['id', 'title', 'bodyMarkdown']); identifier(context.id); text(context.bodyMarkdown);
    if (context.title !== null) text(context.title); return context;
  }); unique(contexts.map(c => c.id));
  const tasks = list(root.tasks, 256).map(value => {
    const task = object(value, ['id', 'number', 'sections'], ['context']); identifier(task.id); integer(task.number);
    if (task.context !== undefined) requireValue(contexts.some(c => c.id === task.context));
    const sections = list(task.sections, 4096); requireValue(sections.length > 0);
    sections.forEach(value => {
      if (typeof value === 'string') { text(value); return; }
      requireValue(value && typeof value === 'object');
      if ((value as { type?: string }).type === 'multipart') {
        const section = object(value, ['type', 'parts']); const parts = list(section.parts, 32);
        requireValue(parts.length > 0); parts.forEach(p => input(p, true));
        unique(parts.map(p => (p as { key: string }).key));
      } else input(value);
    });
    return task;
  }); unique(tasks.map(t => t.id)); unique(tasks.map(t => t.number)); requireValue(tasks.length > 0);
  requireValue(tasks.every((t, i) => i === 0 || Number(t.number) > Number(tasks[i - 1].number)));
  const sources = list(root.textSources, 4096).map(value => {
    const source = object(value, ['id', 'ownerKind', 'ownerId', 'sentenceNumber', 'text']);
    identifier(source.id); identifier(source.ownerId); text(source.text);
    if (source.sentenceNumber !== null) integer(source.sentenceNumber);
    if (source.ownerKind === 'question') requireValue(tasks.some(t => t.id === source.ownerId));
    else {
      requireValue(source.ownerKind === 'context');
      requireValue(contexts.some(c => c.id === source.ownerId && String(c.bodyMarkdown).includes(String(source.text))));
    }
    return source;
  }); unique(sources.map(s => s.id));
  requireValue(encoder.encode(JSON.stringify(value)).length <= 2 * 1024 * 1024);
  return value as SectionTest;
}
export async function readJson(response: Response): Promise<unknown> {
  requireValue(response.headers.get('content-type')?.split(';')[0].trim() === 'application/json' && response.body);
  const reader = response.body.getReader(), chunks: Uint8Array[] = []; let size = 0;
  try {
    while (true) {
      const part = await reader.read(); if (part.done) break;
      size += part.value.byteLength; requireValue(size <= 2 * 1024 * 1024); chunks.push(part.value);
    }
  } finally { await reader.cancel(); reader.releaseLock(); }
  const bytes = new Uint8Array(size); let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
  return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
}
function amount(value: unknown) { text(value, 14); requireValue(quantity.exec(value)?.[0] === value && Number(value) <= 1000000); }
function status(value: unknown) { requireValue(['correct', 'attention', 'partial', 'incorrect'].includes(String(value))); }
function diagnostic(value: unknown) {
  const d = object(value, ['code', 'text']); text(d.text); requireValue(['missing', 'mismatch', 'partial', 'dependency', 'duplicate'].includes(String(d.code)));
}
function path(value: unknown): asserts value is AnswerPath {
  const p = list(value, 3); requireValue(p.length === 2 || p.length === 3);
  requireValue(Number.isSafeInteger(p[0]) && Number(p[0]) >= 0);
  if (p.length === 3) identifier(p[1]);
  requireValue(p.at(-1) === 'value' || p.at(-1) === 'accent');
}
export function admitEvaluation(value: unknown, item: SectionTest, request: EvaluationRequest): EvaluationResult {
  const result = object(value, ['schemaVersion', 'testId', 'definitionRevision', 'requestId', 'tasks', 'earned', 'maximum', 'mark']);
  requireValue(result.schemaVersion === 2 && result.testId === item.test.id &&
    result.definitionRevision === item.definitionRevision && result.requestId === request.requestId);
  amount(result.earned); amount(result.maximum); integer(result.mark); requireValue(result.mark <= 5);
  const tasks = list(result.tasks, 256); requireValue(tasks.length === item.tasks.length);
  tasks.forEach((value, i) => {
    const t = object(value, ['id', 'checks', 'baseAward', 'deductions', 'earned', 'maximum', 'status']);
    requireValue(t.id === item.tasks[i].id); status(t.status); amount(t.baseAward); amount(t.earned); amount(t.maximum);
    const inputs = taskInputs(item.tasks[i]), checks = list(t.checks, 4096);
    requireValue(checks.length === inputs.length); const seen = new Set<string>();
    checks.forEach(value => {
      const c = object(value, ['path', 'inputState', 'earned', 'maximum', 'diagnostics', 'status']); path(c.path);
      const key = pathKey(c.path); requireValue(!seen.has(key) && inputs.some(input => pathKey(input.path) === key)); seen.add(key);
      requireValue(['missing', 'present', 'invalid', 'blocked'].includes(String(c.inputState)));
      amount(c.earned); amount(c.maximum); status(c.status); list(c.diagnostics, 16).forEach(diagnostic);
    });
    const deductions = new Set<string>();
    list(t.deductions, 4096).forEach(value => {
      const d = object(value, ['path', 'amount', 'diagnostic']); path(d.path); const key = pathKey(d.path);
      requireValue(seen.has(key) && !deductions.has(key)); deductions.add(key); amount(d.amount); diagnostic(d.diagnostic);
    });
  });
  return value as EvaluationResult;
}
export async function evaluateTest(item: SectionTest, request: EvaluationRequest, signal: AbortSignal): Promise<EvaluationResult> {
  const body = JSON.stringify(request);
  requireValue(encoder.encode(body).length <= 256 * 1024);
  const response = await fetchApi(`/api/tests/${encodeURIComponent(item.test.id)}/evaluate`, {
    method: 'POST', body, signal, cache: 'no-store', credentials: 'omit', redirect: 'error',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
  });
  if (response.status === 409) throw new Error('Задания изменились. Перезагрузите страницу; ответы будут потеряны.');
  if (!response.ok) throw new Error('Не удалось проверить ответы. Попробуйте ещё раз.');
  return admitEvaluation(await readJson(response), item, request);
}
