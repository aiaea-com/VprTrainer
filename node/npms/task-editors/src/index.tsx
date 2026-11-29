import { useState } from 'react';
import { sameToken } from '@vprtrainer/task-contracts';
import type { InteractionKind, MorphemeMark, QuestionConfig, TaskWork, TokenRef, WordTaskContext } from '@vprtrainer/task-contracts';
import { resolveWord } from '@vprtrainer/text-source';
import { WordSelection } from '@vprtrainer/word-selection';
import { SafeMarkdown } from '@vprtrainer/ui';

type Props = { kind: InteractionKind; config: QuestionConfig; context: WordTaskContext; work: TaskWork; onChange: (work: TaskWork) => void };
const clearedFeatures = { gender: null, declension: null, number: null, case: null };
const featureChoices = {
  gender: [['masculine', 'Мужской'], ['feminine', 'Женский'], ['neuter', 'Средний']],
  declension: [['first', 'Первое'], ['second', 'Второе'], ['third', 'Третье']],
  number: [['singular', 'Единственное'], ['plural', 'Множественное']],
  case: [['nominative', 'Именительный'], ['genitive', 'Родительный'], ['dative', 'Дательный'], ['accusative', 'Винительный'], ['instrumental', 'Творительный'], ['prepositional', 'Предложный']],
};
const featureLabels = { gender: 'Род', declension: 'Склонение', number: 'Число', case: 'Падеж' };
function Features({ work, change, adjective = false }: { work: TaskWork; change: (patch: Partial<TaskWork>) => void; adjective?: boolean }) {
  return <fieldset><legend>Признаки выбранного слова или пары</legend>{(Object.keys(featureChoices) as (keyof typeof featureChoices)[])
    .filter(key => !adjective || key !== 'declension').map(key => <label key={key}>{featureLabels[key]}
      <select aria-label={featureLabels[key]} value={work[key] ?? ''} onChange={e => change({ [key]: e.target.value || null })}>
        <option value="">Не выбрано</option>{featureChoices[key].map(([value, label]) => <option value={value} key={value}>{label}</option>)}
        {adjective && key === 'gender' && <option value="not-applicable">Не определяется</option>}
      </select></label>)}</fieldset>;
}

export function TaskEditor({ kind, config, context, work, onChange }: Props) {
  const change = (patch: Partial<TaskWork>) => onChange({ ...work, ...patch });
  const wordText = (ref: TokenRef) => resolveWord(context.sources, ref)?.text ?? '';
  if (kind === 'free-text') return <label>{config.label}{config.prefix && <p>{config.prefix}</p>}
    <textarea aria-label={config.label} value={work.text} onChange={e => change({ text: e.target.value })} /></label>;
  if (kind === 'outline') return <div>{config.labels!.map((label, i) => <label key={i}>{label}
    <textarea aria-label={label} value={work.lines[i]} onChange={e => change({ lines: work.lines.map((line, j) => i === j ? e.target.value : line) })} /></label>)}</div>;
  if (kind === 'word-stress') return <div aria-label="Ударение">{config.words!.map(word => {
    let offset = 0;
    return <p key={word.id}>{Array.from(word.text).map(char => {
      const position = offset; offset += char.length;
      return /[аеёиоуыэюя]/iu.test(char) ? <button type="button" key={position} aria-label={`${word.text}: ${char}, позиция ${position + 1}`}
        aria-pressed={work.stresses[word.id] === position} className={work.stresses[word.id] === position ? 'stress-mark' : ''}
        onClick={() => change({ stresses: { ...work.stresses, [word.id]: work.stresses[word.id] === position ? null : position } })}>{char}</button> : <span key={position}>{char}</span>;
    })}</p>;
  })}</div>;
  if (kind === 'word-selection') return <WordSelection context={context} selected={work.selected} onChange={selected => change({ selected })} />;
  if (kind === 'morpheme-analysis') return <div>
    <WordSelection context={{ ...context, selectionMode: 'single' }} selected={work.selected} onChange={selected => {
      const unchanged = selected.length === work.selected.length && selected.every((ref, i) => sameToken(ref, work.selected[i]));
      change({ selected, marks: unchanged ? work.marks : [] });
    }} />
    {work.selected[0] && <Morphemes key={`${work.selected[0].sourceId}/${work.selected[0].startUtf16}`} text={wordText(work.selected[0])}
      marks={work.marks} onChange={marks => change({ marks })} />}
    {config.targetDiagramMarkdown && <SafeMarkdown>{config.targetDiagramMarkdown}</SafeMarkdown>}
  </div>;
  if (kind === 'noun-analysis') return <div>
    <WordSelection context={context} selected={work.selected} onChange={selected => {
      const retained = work.analysisTarget && selected.some(ref => sameToken(ref, work.analysisTarget!));
      change({ selected, ...(retained ? {} : { analysisTarget: null, ...clearedFeatures }) });
    }} />
    <label>Слово для разбора<select aria-label="Слово для разбора" value={work.analysisTarget ? work.selected.findIndex(r => sameToken(r, work.analysisTarget!)) : ''}
      onChange={e => change({ analysisTarget: e.target.value === '' ? null : work.selected[Number(e.target.value)], ...clearedFeatures })}>
      <option value="">Выберите слово</option>{work.selected.map((ref, i) => <option value={i} key={i}>{wordText(ref)}</option>)}</select></label>
    {work.analysisTarget && <Features work={work} change={change} />}
  </div>;
  if (kind === 'adjective-pairs') return <div>
    <button type="button" onClick={() => change({ rows: [...work.rows, { id: crypto.randomUUID(), adjective: null, noun: null }] })}>Добавить пару</button>
    {work.rows.map((row, index) => <fieldset key={row.id}><legend>Пара {index + 1}</legend>
      {(['adjective', 'noun'] as const).map(slot => <section key={slot} aria-label={`${slot === 'adjective' ? 'Прилагательное' : 'Существительное'} ${index + 1}`}>
        <h3>{slot === 'adjective' ? 'Прилагательное' : 'Существительное'}</h3>
        <WordSelection context={{ ...context, snapshotId: `${context.snapshotId}/${row.id}/${slot}`, selectionMode: 'single' }}
          selected={row[slot] ? [row[slot]] : []} onChange={selected => {
            if (row[slot] && selected[0] && sameToken(row[slot], selected[0]) || !row[slot] && !selected[0]) return;
            change({
            rows: work.rows.map(r => r.id === row.id ? { ...r, [slot]: selected[0] ?? null } : r),
            ...(work.analysisRowId === row.id ? { analysisRowId: null, ...clearedFeatures } : {}),
          }); }} />
      </section>)}
      <button type="button" aria-label={`Удалить пару ${index + 1}`} onClick={() => change({ rows: work.rows.filter(r => r.id !== row.id),
        ...(work.analysisRowId === row.id ? { analysisRowId: null, ...clearedFeatures } : {}) })}>Удалить пару</button>
    </fieldset>)}
    <label>Пара для разбора<select aria-label="Пара для разбора" value={work.analysisRowId ?? ''}
      onChange={e => change({ analysisRowId: e.target.value || null, ...clearedFeatures })}>
      <option value="">Выберите пару</option>{work.rows.filter(r => r.adjective && r.noun).map(row => <option key={row.id} value={row.id}>{wordText(row.adjective!)} — {wordText(row.noun!)}</option>)}</select></label>
    {work.analysisRowId && <Features work={work} change={change} adjective />}
  </div>;
  return <p role="alert">Тип задания не поддерживается.</p>;
}

function Morphemes({ text, marks, onChange }: { text: string; marks: MorphemeMark[]; onChange: (marks: MorphemeMark[]) => void }) {
  const [start, setStart] = useState(0), [end, setEnd] = useState(text.length);
  const boundaries = [...new Intl.Segmenter('ru', { granularity: 'grapheme' }).segment(text)].map(s => s.index).concat(text.length);
  const labels: Record<MorphemeMark['partKind'], string> = { prefix: 'Приставка', root: 'Корень', suffix: 'Суффикс', ending: 'Окончание' };
  const apply = (partKind: MorphemeMark['partKind']) => {
    if (start > end || !boundaries.includes(start) || !boundaries.includes(end)) return;
    if (start === end ? partKind !== 'ending' || end !== text.length : !/^[\p{L}\p{M}]+$/u.test(text.slice(start, end))) return;
    const mark = { startUtf16: start, lengthUtf16: end - start, partKind };
    onChange([...marks.filter(m => !(m.startUtf16 === start && m.lengthUtf16 === end - start)
      && !(m.startUtf16 < end && m.startUtf16 + m.lengthUtf16 > start)), mark]);
  };
  return <fieldset><legend>Разбор слова: {text}</legend>
    <label>Начало<select aria-label="Начало части слова" value={start} onChange={e => setStart(Number(e.target.value))}>
      {boundaries.map(i => <option key={i} value={i}>{i}: {text.slice(i) || 'конец'}</option>)}</select></label>
    <label>Конец<select aria-label="Конец части слова" value={end} onChange={e => setEnd(Number(e.target.value))}>
      {boundaries.map(i => <option key={i} value={i}>{i}: {text.slice(0, i) || 'начало'}</option>)}</select></label>
    <div>{(Object.keys(labels) as MorphemeMark['partKind'][]).map(kind => <button type="button" key={kind} onClick={() => apply(kind)}>{labels[kind]}</button>)}</div>
    <ol>{marks.map((m, i) => <li key={i}>{labels[m.partKind]}: {text.slice(m.startUtf16, m.startUtf16 + m.lengthUtf16) || 'нулевое'}
      <button type="button" aria-label={`Удалить отметку ${i + 1}`} onClick={() => onChange(marks.filter((_, j) => j !== i))}>Удалить отметку</button></li>)}</ol>
  </fieldset>;
}
