import type { TextSource, TokenRef } from './index.ts';

export type InteractionKind = 'word-selection' | 'word-stress' | 'free-text' | 'outline' | 'morpheme-analysis' | 'noun-analysis' | 'adjective-pairs';
export interface QuestionConfig {
  readonly sourceIds?: readonly string[];
  readonly selectionMode?: 'single' | 'multiple';
  readonly words?: readonly { readonly id: string; readonly text: string }[];
  readonly label?: string;
  readonly prefix?: string | null;
  readonly labels?: readonly string[];
  readonly targetDiagramMarkdown?: string | null;
}
export interface Question {
  readonly id: string; readonly number: number; readonly categoryId: string;
  readonly questionTypeId: string; readonly promptMarkdown: string;
  readonly showContext: boolean; readonly contextId: string | null; readonly config: QuestionConfig;
}
export interface CompleteTest {
  readonly schemaVersion: 1;
  readonly test: { readonly id: string; readonly title: string; readonly educationSystem: string; readonly grade: number; readonly subject: string; readonly language: string };
  readonly categories: readonly { readonly id: string; readonly name: string; readonly operation: string }[];
  readonly questionTypes: readonly { readonly id: string; readonly name: string; readonly interactionKind: InteractionKind; readonly requiredCapabilities: readonly string[] }[];
  readonly contexts: readonly { readonly id: string; readonly title: string | null; readonly bodyMarkdown: string }[];
  readonly textSources: readonly TextSource[];
  readonly questions: readonly Question[];
}
export interface MorphemeMark { startUtf16: number; lengthUtf16: number; partKind: 'prefix' | 'root' | 'suffix' | 'ending' }
export interface PairRow { id: string; adjective: TokenRef | null; noun: TokenRef | null }
/** Page-local work only; never part of the HTTP contract or persisted. */
export interface TaskWork {
  selected: TokenRef[]; text: string; lines: string[]; stresses: Record<string, number | null>;
  marks: MorphemeMark[]; analysisTarget: TokenRef | null;
  gender: string | null; declension: string | null; number: string | null; case: string | null;
  rows: PairRow[]; analysisRowId: string | null;
}
export const emptyWork = (): TaskWork => ({ selected: [], text: '', lines: ['', '', ''], stresses: {}, marks: [],
  analysisTarget: null, gender: null, declension: null, number: null, case: null, rows: [], analysisRowId: null });
