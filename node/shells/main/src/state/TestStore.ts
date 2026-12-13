import { makeAutoObservable, observableRef, runInAction } from 'mobx';
import { emptyWork } from '@vprtrainer/task-contracts';
import type { CompleteTest, SectionTest, TaskWork } from '@vprtrainer/task-contracts';
import { fetchVariant } from '../api/complete-test.ts';

export class TestStore {
  item: CompleteTest | null = null;
  sectionItem: SectionTest | null = null;
  phase: 'loading' | 'ready' | 'error' = 'loading';
  error = '';
  activeId = '';
  generation = 0;
  work = new Map<string, TaskWork>();
  controller?: AbortController;
  constructor() { makeAutoObservable(this, { item: observableRef, sectionItem: observableRef, controller: false }, { autoBind: true }); }
  get active() { return this.item?.questions.find(q => q.id === this.activeId); }
  get context() { const q = this.active; return q?.showContext ? this.item?.contexts.find(c => c.id === q.contextId) : undefined; }
  navigate(id: string) { if (this.item?.questions.some(q => q.id === id)) this.activeId = id; }
  change(id: string, value: TaskWork) { if (id === this.activeId && this.work.has(id)) this.work.set(id, value); }
  clear() { this.controller?.abort(); ++this.generation; this.item = null; this.sectionItem = null; this.activeId = ''; this.work.clear(); this.error = ''; }
  async load(testId = 'demo') {
    this.controller?.abort();
    const generation = ++this.generation, controller = new AbortController(); this.controller = controller;
    this.item = null; this.sectionItem = null; this.work.clear(); this.activeId = ''; this.phase = 'loading'; this.error = '';
    const timer = setTimeout(() => controller.abort(), 30000);
    try {
      const item = await fetchVariant(testId, controller.signal);
      runInAction(() => {
        if (generation !== this.generation) return;
        if (item.schemaVersion === 2) { this.sectionItem = item; this.phase = 'ready'; return; }
        this.item = item; this.activeId = item.questions[0].id;
        this.work = new Map(item.questions.map(q => [q.id, emptyWork()])); this.phase = 'ready';
      });
    } catch (error) {
      runInAction(() => {
        if (generation !== this.generation) return;
        this.phase = 'error'; this.error = error instanceof Error && error.name !== 'AbortError' ? error.message : 'Время загрузки истекло.';
      });
    } finally { clearTimeout(timer); }
  }
}
