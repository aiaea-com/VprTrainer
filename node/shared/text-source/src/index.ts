import type { TextSource, TokenRef } from '@vprtrainer/task-contracts';

export interface WordToken extends TokenRef { readonly text: string }

export function words(source: TextSource): WordToken[] {
  const tokens: WordToken[] = [];
  const boundaries = new Set([0, source.text.length]);
  for (const segment of new Intl.Segmenter('ru', { granularity: 'grapheme' }).segment(source.text)) {
    boundaries.add(segment.index); boundaries.add(segment.index + segment.segment.length);
  }
  for (const match of source.text.matchAll(/\p{L}[\p{L}\p{M}]*(?:[-'’]\p{L}[\p{L}\p{M}]*)*/gu)) {
    if (!boundaries.has(match.index) || !boundaries.has(match.index + match[0].length)) continue;
    tokens.push({ sourceId: source.id, startUtf16: match.index,
      lengthUtf16: match[0].length, text: match[0] });
  }
  return tokens;
}

export function resolveWord(sources: readonly TextSource[], ref: TokenRef): WordToken | undefined {
  if (ref.sourceId === '@page' && ref.value && ref.startUtf16 === 0 && ref.lengthUtf16 === ref.value.length
    && ref.value.length <= 4096 && /^\p{L}[\p{L}\p{M}]*(?:[-'’]\p{L}[\p{L}\p{M}]*)*$/u.test(ref.value)) {
    return { ...ref, text: ref.value };
  }
  if (!Number.isSafeInteger(ref.startUtf16) || !Number.isSafeInteger(ref.lengthUtf16)
    || ref.startUtf16 < 0 || ref.lengthUtf16 <= 0) return;
  const source = sources.find(s => s.id === ref.sourceId);
  return source && words(source).find(w => w.startUtf16 === ref.startUtf16 && w.lengthUtf16 === ref.lengthUtf16);
}
