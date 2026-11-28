import { makeAutoObservable } from 'mobx';
import type { TokenRef, WordTaskContext } from '@vprtrainer/task-contracts';

export class WordFixtureStore {
  selected: TokenRef[] = [];
  mode: 'single' | 'multiple' = 'multiple';
  generation = 0;
  constructor() { makeAutoObservable(this, {}, { autoBind: true }); }
  get context(): WordTaskContext {
    return { hostVersion: 1, snapshotId: `fixture-${this.generation}`, testId: 'synthetic-fixture',
      questionId: 'word-task', questionTypeId: 'word-selection', selectionMode: this.mode,
      sourceIds: ['sentence'], sources: [{ id: 'sentence', ownerKind: 'question', ownerId: 'word-task',
        text: 'Лиса читает книгу. Лиса видит жёлто-зелёный лист.' }] };
  }
  change(value: TokenRef[]): void { this.selected = value; }
  reset(): void { this.selected = []; this.generation++; }
  setMode(mode: 'single' | 'multiple'): void { this.mode = mode; this.reset(); }
}
