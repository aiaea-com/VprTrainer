import { sameToken } from '@vprtrainer/task-contracts';
import type { TokenRef, WordPayload, WordTaskContext } from '@vprtrainer/task-contracts';
import { resolveWord } from '@vprtrainer/text-source';

const fields = ['version', 'testId', 'questionId', 'questionTypeId', 'sourceId', 'startUtf16', 'lengthUtf16'];

export function admitted(context: WordTaskContext, ref: TokenRef): boolean {
  return context.hostVersion === 1 && context.sourceIds.includes(ref.sourceId)
    && !!resolveWord(context.sources, ref);
}

export function payload(context: WordTaskContext, ref: TokenRef): WordPayload | undefined {
  if (!admitted(context, ref)) return;
  return { version: 1, testId: context.testId, questionId: context.questionId,
    questionTypeId: context.questionTypeId, sourceId: ref.sourceId,
    startUtf16: ref.startUtf16, lengthUtf16: ref.lengthUtf16 };
}

export function decodePayload(raw: string, context: WordTaskContext): WordPayload | undefined {
  if (raw.length > 1024) return;
  let value: unknown;
  try { value = JSON.parse(raw); } catch { return; }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return;
  const v = value as Record<string, unknown>;
  if (Object.keys(v).length !== fields.length || !fields.every(f => Object.hasOwn(v, f))) return;
  if (v.version !== 1 || v.testId !== context.testId || v.questionId !== context.questionId
    || v.questionTypeId !== context.questionTypeId || typeof v.sourceId !== 'string'
    || typeof v.startUtf16 !== 'number' || typeof v.lengthUtf16 !== 'number') return;
  const ref = { sourceId: v.sourceId, startUtf16: v.startUtf16, lengthUtf16: v.lengthUtf16 };
  return payload(context, ref);
}

export function selectWord(current: readonly TokenRef[], ref: TokenRef, context: WordTaskContext): TokenRef[] {
  if (!admitted(context, ref) || current.some(token => sameToken(token, ref))) return [...current];
  const selected = { sourceId: ref.sourceId, startUtf16: ref.startUtf16, lengthUtf16: ref.lengthUtf16 };
  return context.selectionMode === 'single' ? [selected] : [...current, selected];
}

export function moveWord(current: readonly TokenRef[], index: number, offset: -1 | 1): TokenRef[] {
  const next = [...current];
  const target = index + offset;
  if (index < 0 || index >= next.length || target < 0 || target >= next.length) return next;
  [next[index], next[target]] = [next[target], next[index]];
  return next;
}

/** A page-local gesture capability: a syntactically valid external payload is not enough. */
export class WordGesture {
  private active?: { snapshotId: string; encoded: string };
  begin(context: WordTaskContext, ref: TokenRef): string | undefined {
    const value = payload(context, ref);
    if (!value) { this.cancel(); return; }
    const encoded = JSON.stringify(value);
    this.active = { snapshotId: context.snapshotId, encoded };
    return encoded;
  }
  accepts(raw: string, context: WordTaskContext): boolean {
    return this.active?.snapshotId === context.snapshotId && this.active.encoded === raw
      && !!decodePayload(raw, context);
  }
  drop(raw: string, context: WordTaskContext): TokenRef | undefined {
    const accepted = this.accepts(raw, context) ? decodePayload(raw, context) : undefined;
    this.cancel();
    return accepted && { sourceId: accepted.sourceId, startUtf16: accepted.startUtf16, lengthUtf16: accepted.lengthUtf16 };
  }
  cancel(): void { this.active = undefined; }
}
