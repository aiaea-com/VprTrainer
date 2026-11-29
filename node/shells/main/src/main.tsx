import { createRoot } from 'react-dom/client';
import { observer } from 'mobx-react-lite';
import { TaskEditor } from '@vprtrainer/task-editors';
import { SafeMarkdown } from '@vprtrainer/ui';
import { TestStore } from './state/TestStore.ts';
import { WordFixture } from './WordFixture.tsx';
import { publication } from './publication.ts';
import { useState } from 'react';
import './styles/main.css';

const store = new TestStore();
const testId = new URLSearchParams(location.search).get('test') ?? publication[0].id;
const App = observer(() => {
  const [grade, setGrade] = useState(new URLSearchParams(location.search).has('test') ? '4' : '');
  const [subject, setSubject] = useState(new URLSearchParams(location.search).has('test') ? 'ru' : '');
  const [toolsTarget, setToolsTarget] = useState<HTMLElement | null>(null);
  const [sourceTarget, setSourceTarget] = useState<HTMLElement | null>(null);
  const q = store.active, item = store.item, context = store.context;
  const type = item?.questionTypes.find(t => t.id === q?.questionTypeId);
  const hasTools = type?.interactionKind === 'morpheme-analysis';
  const inlineSource = context && (type?.interactionKind === 'word-selection' || hasTools)
    ? item?.textSources.find(source => q?.config.sourceIds?.length === 1 && q.config.sourceIds.includes(source.id)
      && context.bodyMarkdown.includes(source.text)) : undefined;
  const sourcePosition = inlineSource && context ? context.bodyMarkdown.indexOf(inlineSource.text) : -1;
  return <main className="app-shell">
    <header className="site-header"><h1>Готовимся к ВПР</h1>
      <select aria-label="Класс" value={grade} onChange={e => { setGrade(e.target.value); setSubject(''); }}>
        <option value="">Класс</option><option value="4">4-й класс</option>
      </select>
      <select aria-label="Предмет" disabled={!grade} value={subject} onChange={e => setSubject(e.target.value)}>
        <option value="">Предмет</option><option value="ru">Русский язык</option>
      </select>
      <select aria-label="Программа" disabled={!subject} value={subject ? item?.test.id ?? '' : ''} onChange={e => {
        if (!e.target.value) return;
        const url = new URL(location.href); url.searchParams.set('test', e.target.value); history.replaceState(null, '', url);
        void store.load(e.target.value);
      }}><option value="">Программа</option><optgroup label="Пробный тест">
        {publication.map(test => <option key={test.id} value={test.id}>{test.title}</option>)}
      </optgroup></select>
      {item && <nav aria-label="Задания">{item.questions.map(question => <button type="button" key={question.id}
        aria-label={`Задание ${question.number}`} aria-current={q?.id === question.id ? 'step' : undefined}
        onClick={() => store.navigate(question.id)}>{question.number}</button>)}</nav>}
    </header>
    {store.phase === 'loading' && <p role="status">Загрузка теста…</p>}
    {store.phase === 'error' && <section role="alert"><p>{store.error}</p><button onClick={() => void store.load(testId)}>Повторить загрузку</button></section>}
    {store.phase === 'ready' && item && q && type && <>
        <div data-testid="test-layout" className={context ? 'test-layout split' : 'test-layout full'}>
          {context && <article className="content-area" aria-label="Контекст задания"><h2>{context.title}</h2>
            {inlineSource ? <><SafeMarkdown>{context.bodyMarkdown.slice(0, sourcePosition)}</SafeMarkdown><div ref={setSourceTarget} className="context-source" />
              <SafeMarkdown>{context.bodyMarkdown.slice(sourcePosition + inlineSource.text.length)}</SafeMarkdown></> : <SafeMarkdown>{context.bodyMarkdown}</SafeMarkdown>}</article>}
          <section aria-label="Задание и работа"><h3>Задание {q.number}</h3><SafeMarkdown>{q.promptMarkdown}</SafeMarkdown>
             <TaskEditor key={`${store.generation}/${q.id}`} kind={type.interactionKind} config={q.config} work={store.work.get(q.id)!}
               toolsTarget={hasTools ? toolsTarget : null} sourceTarget={inlineSource ? sourceTarget : null}
              context={{ hostVersion: 1, snapshotId: String(store.generation), testId: item.test.id, questionId: q.id, questionTypeId: q.questionTypeId,
                sources: item.textSources, sourceIds: q.config.sourceIds ?? [], selectionMode: q.config.selectionMode ?? 'multiple' }}
              onChange={value => store.change(q.id, value)} />
          </section>
          {hasTools && <aside aria-label="Инструменты" ref={setToolsTarget} />}
        </div>
    </>}
  </main>;
});
const fixture = import.meta.env.DEV && new URLSearchParams(location.search).get('fixture') === 'word-selection';
if (!fixture) void store.load(testId);
createRoot(document.getElementById('root')!).render(fixture ? <WordFixture /> : <App />);
