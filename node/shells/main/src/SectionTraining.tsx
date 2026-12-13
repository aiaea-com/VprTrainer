import { useEffect, useRef, useState } from 'react';
import { SafeMarkdown } from '@vprtrainer/ui';
import { inputPresent, pathKey, taskInputs, WORD_MIME } from '@vprtrainer/task-contracts';
import type { AnswerPath, AnswerResult, EvaluationRequest, EvaluationResult, SectionInput, SectionTest, SectionValue, WordTaskContext } from '@vprtrainer/task-contracts';
import { PageDrag, DraggableWords, WordGesture, decodePayload } from '@vprtrainer/word-selection';
import { evaluateTest } from './api/section-test.ts';

type Work = Readonly<Record<string, Readonly<Record<string, SectionValue>>>>;
type Phase = 'editing' | 'confirming' | 'evaluating' | 'failed' | 'finished';
const vowels = /[аеёиоуыэюя]/iu;
const symbols = { prefix: '⌐', root: '⌒', suffix: '∧', ending: '□' };

export function SectionTraining({ item }: { item: SectionTest }) {
  const [active, setActive] = useState(item.tasks[0].id), [work, setWork] = useState<Work>({});
  const [phase, setPhase] = useState<Phase>('editing'), [result, setResult] = useState<EvaluationResult>();
  const [error, setError] = useState(''), [elapsed, setElapsed] = useState(0);
  const start = useRef(performance.now()), request = useRef<EvaluationRequest | undefined>(undefined);
  const inFlight = useRef<AbortController | undefined>(undefined), serial = useRef(0), mounted = useRef(true);
  const snapshotId = useRef(crypto.randomUUID());
  useEffect(() => {
    const timer = setInterval(() => setElapsed(Math.max(0, performance.now() - start.current)), 250);
    return () => { clearInterval(timer); mounted.current = false; ++serial.current; inFlight.current?.abort(); };
  }, []);
  const locked = phase === 'evaluating' || phase === 'failed' || phase === 'finished';
  const task = item.tasks.find(t => t.id === active), context = item.contexts.find(c => c.id === task?.context);
  const taskResult = result?.tasks.find(t => t.id === active);
  const dragContext: WordTaskContext = { hostVersion: 1, snapshotId: snapshotId.current, testId: item.test.id,
    questionId: task?.id ?? '', questionTypeId: 'sections', sources: item.textSources, sourceIds: [], selectionMode: 'multiple' };
  const renderText = locked ? undefined : (text: string) => <DraggableWords text={text} context={dragContext} preserveValue />;
  function change(path: AnswerPath, value: SectionValue | undefined) {
    if (locked || !task || phase !== 'editing') return;
    setWork(previous => {
      const next = { ...previous[task.id] };
      if (value === undefined) delete next[pathKey(path)]; else next[pathKey(path)] = value;
      return { ...previous, [task.id]: next };
    });
  }
  async function evaluate(snapshot: EvaluationRequest) {
    if (inFlight.current) return;
    const controller = new AbortController(), attempt = ++serial.current; inFlight.current = controller;
    setPhase('evaluating'); setError('');
    const timer = setTimeout(() => controller.abort(), 30000);
    try {
      const response = await evaluateTest(item, snapshot, controller.signal);
      if (!mounted.current || attempt !== serial.current) return;
      setResult(response); setPhase('finished');
    } catch (failure) {
      if (!mounted.current || attempt !== serial.current) return;
      setError(failure instanceof Error && failure.name !== 'AbortError' ? failure.message : 'Не удалось проверить ответы. Попробуйте ещё раз.');
      setPhase('failed');
    } finally { clearTimeout(timer); if (attempt === serial.current) inFlight.current = undefined; }
  }
  function finish(confirmed = false) {
    if (inFlight.current) return;
    if (phase !== 'editing' && phase !== 'confirming') return;
    const remainingMilliseconds = 2700000 - (performance.now() - start.current);
    if (!confirmed && remainingMilliseconds >= 60000) { setPhase('confirming'); setActive('finish'); return; }
    const snapshot: EvaluationRequest = {
      schemaVersion: 2, definitionRevision: item.definitionRevision, requestId: crypto.randomUUID(),
      answers: item.tasks.map(task => ({
        taskId: task.id, values: taskInputs(task).flatMap(({ path }) => {
          const value = work[task.id]?.[pathKey(path)]; return value === undefined ? [] : [{ path, value }];
        }),
      })),
    };
    request.current = snapshot; void evaluate(snapshot);
  }
  const remaining = Math.max(0, Math.floor(2700 - Math.max(elapsed, performance.now() - start.current) / 1000));
  return <PageDrag context={dragContext}><div className="section-training">
    <div className="training-toolbar">
      <nav aria-label="Задания">{item.tasks.map(t => {
        const assessment = result?.tasks.find(r => r.id === t.id);
        const complete = taskInputs(t).every(({ input, path }) => inputPresent(input, work[t.id]?.[pathKey(path)]));
        return <button key={t.id} aria-label={`Задание ${t.number}`} aria-current={active === t.id ? 'step' : undefined}
          className={assessment ? `assessment-${assessment.status}` : complete ? 'task-answered' : ''}
          onClick={() => { setActive(t.id); if (phase === 'confirming') setPhase('editing'); }}>{t.number}</button>;
      })}<button aria-current={active === 'finish' ? 'step' : undefined} onClick={() => setActive('finish')}>Завершение</button></nav>
      {phase !== 'finished' && <span role="timer" aria-label="Время работы">
        {remaining > 0 ? `${Math.floor(remaining / 60)}:${String(remaining % 60).padStart(2, '0')}` : 'Время вышло — можно продолжить работу'}
      </span>}
      {active !== 'finish' && phase === 'editing' && <button onClick={() => { setActive('finish'); finish(); }}>Завершить</button>}
    </div>
    {active === 'finish' ? <section className="finish-page" aria-label="Завершение работы">
      <h2>{phase === 'finished' ? 'Результаты работы' : 'Завершение работы'}</h2>
      {phase === 'editing' && <><p>Проверьте, на все ли вопросы вы ответили. После завершения изменить ответы нельзя.</p>
        <button onClick={() => finish()}>Завершить работу</button></>}
      {phase === 'confirming' && <div role="group" aria-label="Подтверждение завершения">
        <p>Завершить работу и проверить ответы?</p><button onClick={() => finish(true)}>Да, завершить</button>
        <button onClick={() => setPhase('editing')}>Нет, я ещё подумаю</button></div>}
      {phase === 'evaluating' && <p role="status">Проверяем ответы…</p>}
      {phase === 'failed' && <div role="alert"><p>{error}</p>
        <button onClick={() => { if (request.current) void evaluate(request.current); }}>Повторить проверку</button></div>}
      {result && <><p className="teacher-mark">Баллы: {result.earned} из {result.maximum}. Оценка: {result.mark}.</p>
        <p>Работа завершена. Ответы доступны только для просмотра.</p>
        <ol className="assessment-summary">{result.tasks.map(t => <li key={t.id} className={`assessment-${t.status}`}>
          <button onClick={() => setActive(t.id)}>Задание {item.tasks.find(task => task.id === t.id)?.number}</button>
          <span className="teacher-mark">{t.earned} / {t.maximum}</span>
        </li>)}</ol></>}
    </section> : task && <div data-testid="test-layout" className={`test-layout ${context ? 'split' : 'full'}`}>
      {context && <article className="content-area" aria-label="Контекст задания"><h2>{context.title}</h2><SafeMarkdown renderText={renderText}>{context.bodyMarkdown}</SafeMarkdown></article>}
      <section aria-label="Задание и работа" className={taskResult ? `assessment-${taskResult.status}` : ''}>
        <h3>Задание {task.number}</h3>
        {task.sections.map((section, index) => {
          if (typeof section === 'string') return <SafeMarkdown key={index} renderText={renderText}>{section}</SafeMarkdown>;
          if (section.type === 'multipart') return <fieldset key={index}><legend>Разбор слова</legend>{section.parts.map(input => {
            const path: AnswerPath = [index, input.key!, input.type === 'ru-word' ? 'accent' : 'value'];
            return <Input key={input.key} input={input} path={path} value={work[task.id]?.[pathKey(path)]}
              context={dragContext}
              disabled={locked || phase === 'confirming'} onChange={change} result={taskResult?.checks.find(c => pathKey(c.path) === pathKey(path))} />;
          })}</fieldset>;
          const path: AnswerPath = [index, section.type === 'ru-word' ? 'accent' : 'value'];
          return <Input key={index} input={section} path={path} value={work[task.id]?.[pathKey(path)]}
            context={dragContext}
            disabled={locked || phase === 'confirming'} onChange={change} result={taskResult?.checks.find(c => pathKey(c.path) === pathKey(path))} />;
        })}
        {taskResult && <p className="teacher-mark">За задание: {taskResult.earned} из {taskResult.maximum}</p>}
      </section>
    </div>}
  </div></PageDrag>;
}

function Input({ input, path, value, disabled, onChange, result, context }: {
  input: SectionInput; path: AnswerPath; value: SectionValue | undefined; disabled: boolean;
  onChange: (path: AnswerPath, value: SectionValue | undefined) => void; result?: AnswerResult;
  context: WordTaskContext;
}) {
  const label = input.label ?? input.prefix ?? `Ответ ${path[0]}`;
  let editor;
  if (input.type === 'ru-word' && input.parts) return <div aria-label="Схема состава слова" className="parts-diagram">
    {input.parts.map((part, i) => <span key={i} data-part={part.type} style={{ flexGrow: part.length ?? 1 }}>{symbols[part.type]}</span>)}</div>;
  if (input.type === 'ru-word') {
    const letters = [...new Intl.Segmenter('ru', { granularity: 'grapheme' }).segment(input.text!)].map(s => s.segment);
    editor = <div role="group" aria-label={input.text} className="letter-word">{letters.map((letter, i) => vowels.test(letter) ?
      <button key={i} className={`letter ${value === i + 1 ? 'pupil-text' : ''}`} disabled={disabled} aria-label={`Ударение: ${input.text}, буква ${i + 1}`}
        aria-pressed={value === i + 1} onClick={() => onChange(path, value === i + 1 ? undefined : i + 1)}>{letter}{value === i + 1 ? '\u0301' : ''}</button>
      : <span key={i} className="letter">{letter}</span>)}</div>;
  } else if (input.type === 'selection') {
    const multiple = (input.count ?? 1) > 1;
    editor = <label>{label}<select className="pupil-text" aria-label={label} multiple={multiple} disabled={disabled}
      value={multiple ? Array.isArray(value) ? [...value] : [] : typeof value === 'string' ? value : ''}
      onChange={event => onChange(path, multiple ? [...event.target.selectedOptions].map(option => option.value) : event.target.value)}>
      {!multiple && <option value="" disabled>Выберите ответ</option>}
      {Object.entries(input.options!).map(([key, text]) => <option key={key} value={key}>{text}</option>)}
    </select></label>;
  } else editor = <WordInput label={label} value={typeof value === 'string' ? value : ''} disabled={disabled}
    context={context} collection={input.type === 'string-collection'} onChange={value => onChange(path, value)} />;
  return <div data-testid={`answer-${pathKey(path)}`} className={`section-answer ${result ? `assessment-${result.status}` : ''}`}>
    {input.prefix && input.type !== 'selection' && <span>{input.prefix}</span>}{editor}
    {result && <div className="teacher-mark" aria-label="Результат ответа">
      {result.earned === result.maximum && <span>+ </span>}<span>{result.earned} / {result.maximum}</span>
      {result.diagnostics.map((d, i) => <p key={i}>{d.text}</p>)}
    </div>}
  </div>;
}

function WordInput({ label, value, disabled, context, collection, onChange }: {
  label: string; value: string; disabled: boolean; context: WordTaskContext; collection: boolean; onChange: (value: string) => void;
}) {
  const element = useRef<HTMLDivElement>(null), [picked, setPicked] = useState<string>();
  const current = useRef({ disabled, value, context, collection, onChange }); current.current = { disabled, value, context, collection, onChange };
  function place(raw: string) {
    const state = current.current; if (state.disabled) return;
    const ref = new WordGesture().drop(raw, state.context);
    const word = ref && decodePayload(raw)?.value;
    if (!word) return;
    const next = state.collection && state.value.trim() ? `${state.value}; ${word}` : word;
    if (new TextEncoder().encode(next).length <= 4096) state.onChange(next);
    setPicked(undefined);
  }
  useEffect(() => {
    const pick = (event: Event) => { if (!current.current.disabled) setPicked((event as CustomEvent<string>).detail); };
    const drop = (event: Event) => place((event as CustomEvent<string>).detail);
    const target = element.current;
    document.addEventListener('vpr-word-pick', pick); target?.addEventListener('vpr-word-drop', drop);
    return () => { document.removeEventListener('vpr-word-pick', pick); target?.removeEventListener('vpr-word-drop', drop); };
  }, [context.snapshotId, context.questionId]);
  return <div ref={element} className="drop-workspace" role="region" aria-label={label}
    onDragOver={event => { if (!disabled && [WORD_MIME, 'application/json'].some(type => event.dataTransfer.types.includes(type))) event.preventDefault(); }}
    onDrop={event => { event.preventDefault(); place(event.dataTransfer.getData(WORD_MIME) || event.dataTransfer.getData('application/json')); }}>
    <label>{label}<input className="pupil-text" aria-label={label} value={value} readOnly={disabled} maxLength={4096}
      onChange={event => { if (!disabled && new TextEncoder().encode(event.target.value).length <= 4096) onChange(event.target.value); }} /></label>
    {value && <span className="pupil-text" data-testid="selected-word">
      {disabled ? value : <DraggableWords text={value} context={context} preserveValue />}
    </span>}
    {!disabled && <button disabled={!picked} onClick={() => { if (picked) place(picked); }}>Поместить слово</button>}
  </div>;
}
