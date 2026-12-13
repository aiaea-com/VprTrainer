import { createRoot } from 'react-dom/client';
import { observer } from 'mobx-react-lite';
import { TaskEditor } from '@vprtrainer/task-editors';
import { PageDrag, DraggableWords } from '@vprtrainer/word-selection';
import type { WordTaskContext } from '@vprtrainer/task-contracts';
import { SafeMarkdown } from '@vprtrainer/ui';
import { TestStore } from './state/TestStore.ts';
import { WordFixture } from './WordFixture.tsx';
import { programDestination, trialPrograms, subscriptionPrograms, moreSubscription, subscriptionPath, useWorkshopNavigation, workshopRoute } from './navigation.ts';
import { MobileFullscreen } from './MobileFullscreen.tsx';
import { SectionTraining } from './SectionTraining.tsx';
import { useEffect, useState } from 'react';
import './styles/main.css';
import { createSpaVersionMonitor } from './build-version.ts';
import { setApiVersionObserver } from './api/transport.ts';

declare const __SPA_COMMIT__: string;
const spaCommit = __SPA_COMMIT__;
document.documentElement.dataset.spaCommit = spaCommit;
const version = createSpaVersionMonitor(spaCommit,
  status => { document.documentElement.dataset.spaUpdate = status; }, () => location.reload(),
  { getItem: key => sessionStorage.getItem(key), setItem: (key, value) => sessionStorage.setItem(key, value) });
setApiVersionObserver(version.observe);
void version.check();

const store = new TestStore();
const App = observer(() => {
  const { path, navigate } = useWorkshopNavigation(), route = workshopRoute(path);
  const subscription = path === subscriptionPath;
  const legacyId = new URLSearchParams(location.search).get('test');
  const testId = route.testId ?? (path === '/' && legacyId ? legacyId : undefined);
  const grade = testId ? '4' : route.grade, subject = testId ? 'ru' : route.subject;
  const [toolsTarget, setToolsTarget] = useState<HTMLElement | null>(null);
  const [fullscreenTarget, setFullscreenTarget] = useState<HTMLElement | null>(null);
  useEffect(() => { if (testId) void store.load(testId); else store.clear(); }, [testId]);
  const q = store.active, item = store.item, context = store.context;
  const type = item?.questionTypes.find(t => t.id === q?.questionTypeId);
  const hasTools = type?.interactionKind === 'morpheme-analysis';
  const dragContext: WordTaskContext = { hostVersion: 1, snapshotId: String(store.generation), testId: item?.test.id ?? '',
    questionId: q?.id ?? '', questionTypeId: q?.questionTypeId ?? '', sources: item?.textSources ?? [],
    sourceIds: context ? [] : q?.config.sourceIds ?? [], selectionMode: q?.config.selectionMode ?? 'multiple' };
  const draggable = type && ['word-selection', 'morpheme-analysis', 'noun-analysis', 'adjective-pairs'].includes(type.interactionKind);
  const renderText = draggable ? (text: string) => <DraggableWords text={text} context={dragContext} /> : undefined;
  return <main className="app-shell">
    <header className="site-header"><h1>Готовимся к ВПР</h1>
      <select aria-label="Класс" value={grade} onChange={() => navigate('/workshops/ru-ru/grade4')}>
        <option value="" disabled>Класс</option><option value="4">4-й класс</option>
      </select>
      <select aria-label="Предмет" disabled={!grade} value={subject} onChange={() => navigate('/workshops/ru-ru/grade4/russian')}>
        <option value="" disabled>Предмет</option><option value="ru">Русский язык</option>
      </select>
      <select aria-label="Программа" disabled={!subject} value={subscription ? moreSubscription : store.sectionItem?.test.id ?? item?.test.id ?? ''} onChange={e => {
        const next = programDestination(e.target.value); if (next) navigate(next);
      }}><option value="" disabled>Программа</option><optgroup label="Пробный тест">
        {trialPrograms.map(test => <option key={test.id} value={test.id}>{test.title}</option>)}
      </optgroup><optgroup label="Больше вариантов по подписке">
        {subscriptionPrograms.map(test => <option key={test.id} value={test.id}>{test.title}</option>)}
        <option value={moreSubscription}>И многое другое по подписке...</option>
      </optgroup></select>
      {testId && item && <nav aria-label="Задания">{item.questions.map(question => <button type="button" key={question.id}
        aria-label={`Задание ${question.number}`} aria-current={q?.id === question.id ? 'step' : undefined}
        onClick={() => store.navigate(question.id)}>{question.number}</button>)}</nav>}
      <span className="fullscreen-controls" ref={setFullscreenTarget} aria-label="Режим экрана" />
    </header>
    <MobileFullscreen headerTarget={fullscreenTarget} />
    {!testId && <section className="landing" aria-label={subscription ? 'Оформление подписки' : 'Выбор тренировки'}>
      {subscription ? <><h2>Оформление подписки</h2><p>Уже скоро</p></>
        : route.missing ? <><h2>Страница не найдена</h2><p>Такой тренировки пока нет. Выберите доступную программу.</p></>
        : <><h2>Попробуйте тесты для ВПР</h2><p>Готовьтесь к ВПР по русскому языку, математике и другим предметам.</p>
          <p>Сейчас доступны авторские тренировки по русскому языку для 4-го класса. Математика и другие предметы — скоро.</p>
          <p>Выберите класс, предмет и программу. На работу отводится 45 минут; после истечения времени можно продолжить.</p></>}
      <nav aria-label="Доступные тренировки">{[
        { title: 'Пробный тест', entries: trialPrograms },
        { title: 'Больше вариантов по подписке', entries: [...subscriptionPrograms, { id: moreSubscription, title: 'И многое другое по подписке...' }] },
      ].map(group => <section className="program-group" key={group.title}><h3>{group.title}</h3>{group.entries.map(test => <a key={test.id} href={programDestination(test.id)}
        onClick={e => { if (e.button === 0 && !e.ctrlKey && !e.metaKey && !e.shiftKey && !e.altKey) {
          e.preventDefault(); navigate(programDestination(test.id)!);
        } }}>{test.title}</a>)}</section>)}</nav>
    </section>}
    {testId && store.phase === 'loading' && <p role="status">Загрузка теста…</p>}
    {testId && store.phase === 'error' && <section role="alert"><p>{store.error}</p><button onClick={() => void store.load(testId)}>Повторить загрузку</button></section>}
    {testId && store.phase === 'ready' && store.sectionItem && <SectionTraining key={store.generation} item={store.sectionItem} />}
    {testId && store.phase === 'ready' && item && q && type && <PageDrag key={`${store.generation}/${q.id}`} context={dragContext}>
      <div data-testid="test-layout" className={context ? 'test-layout split' : 'test-layout full'}>
        {context && <article className="content-area" aria-label="Контекст задания"><h2>{context.title}</h2>
          <SafeMarkdown renderText={renderText}>{context.bodyMarkdown}</SafeMarkdown></article>}
        <section aria-label="Задание и работа"><h3>Задание {q.number}</h3>
          <SafeMarkdown renderText={renderText}>{q.promptMarkdown.replace(/\s*Правильность не проверяется\./g, '')}</SafeMarkdown>
          <TaskEditor key={`${store.generation}/${q.id}`} kind={type.interactionKind} config={q.config} work={store.work.get(q.id)!}
            toolsTarget={hasTools ? toolsTarget : null} context={dragContext} onChange={value => store.change(q.id, value)} />
        </section>
        {hasTools && <aside aria-label="Инструменты" ref={setToolsTarget} />}
      </div>
    </PageDrag>}
  </main>;
});
const fixture = import.meta.env.DEV && new URLSearchParams(location.search).get('fixture') === 'word-selection';
createRoot(document.getElementById('root')!).render(fixture ? <WordFixture /> : <App />);
