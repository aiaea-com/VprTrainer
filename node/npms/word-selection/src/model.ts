import { sameToken } from '@vprtrainer/task-contracts';
import type { TokenRef, WordPayload, WordTaskContext } from '@vprtrainer/task-contracts';
import { resolveWord, words } from '@vprtrainer/text-source';

const normalized = (value: string) => value.normalize('NFC').toLocaleLowerCase('ru');
export function decodePayload(raw: string, _context?: WordTaskContext): WordPayload | undefined {
  if (raw.length > 8192) return;
  let value: unknown;
  try { value = JSON.parse(raw); } catch { return; }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return;
  const v = value as Record<string, unknown>;
  if (Object.keys(v).length !== 2 || typeof v.type !== 'string' || typeof v.value !== 'string'
    || !v.value.trim() || v.value.length > 4096) return;
  const type = normalized(v.type);
  if (type !== 'string/word' && type !== 'string/letter' && type !== 'string/sentence') return;
  if (type === 'string/word' && !/^\p{L}[\p{L}\p{M}]*(?:[-'’]\p{L}[\p{L}\p{M}]*)*$/u.test(v.value)) return;
  if (type === 'string/letter' && (!/^\p{L}\p{M}*$/u.test(v.value)
    || [...new Intl.Segmenter('ru', { granularity: 'grapheme' }).segment(v.value)].length !== 1)) return;
  return { type, value: v.value };
}

export function admitted(context: WordTaskContext, ref: TokenRef): boolean {
  return context.hostVersion === 1 && !!resolveWord(context.sources, ref);
}
export function payload(context: WordTaskContext, ref: TokenRef): WordPayload | undefined {
  const word = admitted(context, ref) && resolveWord(context.sources, ref);
  return word ? { type: 'string/word', value: word.text } : undefined;
}
export function payloadRef(raw: string, context: WordTaskContext): TokenRef | undefined {
  const value = decodePayload(raw);
  if (value?.type !== 'string/word') return;
  const word = context.sources.flatMap(words).find(word => normalized(word.text) === normalized(value.value));
  return word ? { sourceId: word.sourceId, startUtf16: word.startUtf16, lengthUtf16: word.lengthUtf16 }
    : { sourceId: '@page', startUtf16: 0, lengthUtf16: value.value.length, value: value.value };
}
export function selectWord(current: readonly TokenRef[], ref: TokenRef, context: WordTaskContext): TokenRef[] {
  if (!admitted(context, ref) || current.some(token => sameToken(token, ref))) return [...current];
  const selected: TokenRef = { sourceId: ref.sourceId, startUtf16: ref.startUtf16, lengthUtf16: ref.lengthUtf16,
    ...(ref.value === undefined ? {} : { value: ref.value }) };
  return context.selectionMode === 'single' ? [selected] : [...current, selected];
}
export function moveWord(current: readonly TokenRef[], index: number, offset: -1 | 1): TokenRef[] {
  const next = [...current], target = index + offset;
  if (index < 0 || index >= next.length || target < 0 || target >= next.length) return next;
  [next[index], next[target]] = [next[target], next[index]];
  return next;
}

// One document/page generation, shared by every editor, not one source/answer.
let active: { page: string; raw?: string; ref?: TokenRef } | undefined;
const pageKey = (context: WordTaskContext) => `${context.testId}/${context.snapshotId.split('/')[0]}`;
export class WordGesture {
  begin(context: WordTaskContext, ref: TokenRef): string | undefined {
    const value = payload(context, ref);
    if (!value) { this.cancel(); return; }
    const raw = JSON.stringify(value); active = { page: pageKey(context), raw, ref }; return raw;
  }
  /** Called only for a dragstart originating in the current document. */
  beginDocument(context: WordTaskContext) { active = { page: pageKey(context) }; }
  accepts(raw: string, context: WordTaskContext): boolean {
    return active?.page === pageKey(context) && !!payloadRef(raw, context);
  }
  drop(raw: string, context: WordTaskContext): TokenRef | undefined {
    const ref = this.accepts(raw, context)
      ? active?.raw === raw && active.ref && admitted(context, active.ref) ? active.ref : payloadRef(raw, context)
      : undefined;
    this.cancel(); return ref;
  }
  cancel(): void { active = undefined; }
}
