import { createRoot } from 'react-dom/client';
import { observer } from 'mobx-react-lite';
import { TaskEditor } from '@vprtrainer/task-editors';
import { SafeMarkdown } from '@vprtrainer/ui';
import { TestStore } from './state/TestStore.ts';
import { WordFixture } from './WordFixture.tsx';
import { publication } from './publication.ts';
import './styles/main.css';

const store = new TestStore();
const testId = new URLSearchParams(location.search).get('test') ?? publication[0].id;
const App = observer(() => {
  const q = store.active, item = store.item, context = store.context;
  const type = item?.questionTypes.find(t => t.id === q?.questionTypeId);
  return <main className="mx-auto max-w-7xl space-y-6 p-8">
    <header><h1 className="text-3xl font-bold">VPR Trainer</h1>
      <p>Авторские тренировочные задания. Не официальный вариант ВПР.</p>
      <p>Работа хранится только в памяти страницы. Обновление страницы и смена текста удалят её.</p>
      <nav aria-label="Тексты для тренировки">{publication.map(test => <a key={test.id} href={`?test=${test.id}`}
        aria-current={testId === test.id ? 'page' : undefined}>{test.title}</a>)}</nav>
    </header>
    {store.phase === 'loading' && <p role="status">Загрузка теста…</p>}
    {store.phase === 'error' && <section role="alert"><p>{store.error}</p><button onClick={() => void store.load(testId)}>Повторить загрузку</button></section>}
    {store.phase === 'ready' && item && q && type && <>
      <h2 className="text-xl font-bold">{item.test.title}</h2>
      {!matchMedia('(min-width: 900px) and (any-pointer: fine)').matches ? <p role="alert">Для этого теста нужен большой экран, клавиатура и мышь.</p> : <>
        <nav aria-label="Задания">{item.questions.map(question => <button type="button" key={question.id}
          aria-label={`Задание ${question.number}`} aria-current={q.id === question.id ? 'step' : undefined}
          onClick={() => store.navigate(question.id)}>{question.number}</button>)}</nav>
        <div data-testid="test-layout" className={context ? 'test-layout split' : 'test-layout full'}>
          {context && <article aria-label="Контекст задания"><h3>{context.title}</h3><SafeMarkdown>{context.bodyMarkdown}</SafeMarkdown></article>}
          <section aria-label="Задание и работа"><h3>Задание {q.number}</h3><SafeMarkdown>{q.promptMarkdown}</SafeMarkdown>
            <TaskEditor key={`${store.generation}/${q.id}`} kind={type.interactionKind} config={q.config} work={store.work.get(q.id)!}
              context={{ hostVersion: 1, snapshotId: String(store.generation), testId: item.test.id, questionId: q.id, questionTypeId: q.questionTypeId,
                sources: item.textSources, sourceIds: q.config.sourceIds ?? [], selectionMode: q.config.selectionMode ?? 'multiple' }}
              onChange={value => store.change(q.id, value)} />
          </section>
        </div>
      </>}
    </>}
  </main>;
});
const fixture = import.meta.env.DEV && new URLSearchParams(location.search).get('fixture') === 'word-selection';
if (!fixture) void store.load(testId);
createRoot(document.getElementById('root')!).render(fixture ? <WordFixture /> : <App />);
