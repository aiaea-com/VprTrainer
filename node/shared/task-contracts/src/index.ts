export const TASK_HOST_VERSION = 1 as const;
export * from './test.ts';
export * from './sections.ts';
export const WORD_MIME = 'application/x-vprtrainer-word+json';

export interface TextSource {
  readonly id: string;
  readonly ownerKind: 'question' | 'context';
  readonly ownerId: string;
  readonly sentenceNumber?: number;
  readonly text: string;
}

export interface TokenRef {
  readonly sourceId: string;
  readonly startUtf16: number;
  readonly lengthUtf16: number;
  /** Page-only value when the drag did not originate in a canonical text source. */
  readonly value?: string;
}

export interface WordPayload {
  readonly type: 'string/word' | 'string/letter' | 'string/sentence';
  readonly value: string;
}

export interface WordTaskContext {
  readonly hostVersion: 1;
  readonly snapshotId: string;
  readonly testId: string;
  readonly questionId: string;
  readonly questionTypeId: string;
  readonly sources: readonly TextSource[];
  readonly sourceIds: readonly string[];
  readonly selectionMode: 'single' | 'multiple';
}

export const sameToken = (a: TokenRef, b: TokenRef): boolean =>
  a.value !== undefined || b.value !== undefined
    ? a.value?.normalize('NFC').toLocaleLowerCase('ru') === b.value?.normalize('NFC').toLocaleLowerCase('ru')
    : a.sourceId === b.sourceId && a.startUtf16 === b.startUtf16 && a.lengthUtf16 === b.lengthUtf16;
