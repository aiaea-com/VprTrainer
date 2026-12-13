import type { CompleteTest } from './test.ts';

export type AnswerPath = readonly [number, 'value' | 'accent'] | readonly [number, string, 'value' | 'accent'];
export type SectionValue = string | number | readonly string[];
export interface SectionInput {
  readonly type: 'string' | 'text-input' | 'word' | 'string-collection' | 'selection' | 'ru-word';
  readonly key?: string; readonly label?: string; readonly prefix?: string;
  readonly text?: string; readonly count?: number; readonly options?: Readonly<Record<string, string>>;
  readonly parts?: readonly { readonly type: 'prefix' | 'root' | 'suffix' | 'ending'; readonly length?: number }[];
}
export type Section = string | SectionInput | { readonly type: 'multipart'; readonly parts: readonly SectionInput[] };
export interface SectionTask {
  readonly id: string; readonly number: number; readonly context?: string; readonly sections: readonly Section[];
}
export interface SectionTest {
  readonly schemaVersion: 2; readonly test: CompleteTest['test']; readonly categories: CompleteTest['categories'];
  readonly contexts: CompleteTest['contexts']; readonly textSources: CompleteTest['textSources'];
  readonly definitionRevision: string; readonly assessment: { readonly durationSeconds: 2700 };
  readonly tasks: readonly SectionTask[];
}
export interface SectionTaskWork {
  readonly taskId: string; readonly values: readonly { readonly path: AnswerPath; readonly value: SectionValue }[];
}
export interface EvaluationRequest {
  readonly schemaVersion: 2; readonly definitionRevision: string; readonly requestId: string;
  readonly answers: readonly SectionTaskWork[];
}
export type AssessmentStatus = 'correct' | 'attention' | 'partial' | 'incorrect';
export interface Diagnostic { readonly code: string; readonly text: string }
export interface AnswerResult {
  readonly path: AnswerPath; readonly inputState: 'missing' | 'present' | 'invalid' | 'blocked';
  readonly earned: string; readonly maximum: string; readonly diagnostics: readonly Diagnostic[]; readonly status: AssessmentStatus;
}
export interface TaskResult {
  readonly id: string; readonly checks: readonly AnswerResult[]; readonly baseAward: string;
  readonly deductions: readonly { readonly path: AnswerPath; readonly amount: string; readonly diagnostic: Diagnostic }[];
  readonly earned: string; readonly maximum: string; readonly status: AssessmentStatus;
}
export interface EvaluationResult {
  readonly schemaVersion: 2; readonly testId: string; readonly definitionRevision: string; readonly requestId: string;
  readonly tasks: readonly TaskResult[]; readonly earned: string; readonly maximum: string; readonly mark: number;
}
export const pathKey = (path: AnswerPath): string => JSON.stringify(path);
/** Presentation-only addresses: no expected answers or matching algorithm. */
export function taskInputs(task: SectionTask): readonly { path: AnswerPath; input: SectionInput }[] {
  return task.sections.flatMap((section, index) => {
    if (typeof section === 'string') return [];
    if (section.type === 'multipart') return section.parts.map(input => ({
      path: [index, input.key!, input.type === 'ru-word' ? 'accent' : 'value'] as AnswerPath, input,
    }));
    if (section.type === 'ru-word' && !section.text) return [];
    return [{ path: [index, section.type === 'ru-word' ? 'accent' : 'value'] as AnswerPath, input: section }];
  });
}
/** Presence only; never compare work with any expected answer during editing. */
export function inputPresent(input: SectionInput, value: SectionValue | undefined): boolean {
  if (value === undefined) return false;
  if (input.type === 'ru-word') return typeof value === 'number';
  if (Array.isArray(value)) return value.length > 0;
  if (typeof value !== 'string') return false;
  return input.type === 'string-collection' ? value.split(/[,;]/).some(item => /[^\s.]/u.test(item)) : value.trim().length > 0;
}
