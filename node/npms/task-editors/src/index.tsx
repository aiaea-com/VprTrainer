import { useEffect, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { sameToken } from '@vprtrainer/task-contracts';
import type { InteractionKind, MorphemeMark, QuestionConfig, TaskWork, TokenRef, WordTaskContext } from '@vprtrainer/task-contracts';
import { resolveWord } from '@vprtrainer/text-source';
import { WordSelection } from '@vprtrainer/word-selection';
import { SafeMarkdown } from '@vprtrainer/ui';

type Props = { kind: InteractionKind; config: QuestionConfig; context: WordTaskContext; work: TaskWork; onChange: (work: TaskWork) => void;
  toolsTarget?: HTMLElement | null; sourceTarget?: HTMLElement | null };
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

export function TaskEditor({ kind, config, context, work, onChange, toolsTarget, sourceTarget }: Props) {
  const [tool, setTool] = useState<MorphemeMark['partKind']>('root');
  const change = (patch: Partial<TaskWork>) => onChange({ ...work, ...patch });
  const wordText = (ref: TokenRef) => resolveWord(context.sources, ref)?.text ?? '';
  if (kind === 'free-text') return <label>{config.label}{config.prefix && <p>{config.prefix}</p>}
    <textarea aria-label={config.label} value={work.text} onChange={e => change({ text: e.target.value })} /></label>;
  if (kind === 'outline') return <div>{config.labels!.map((label, i) => <label key={i}>{label}
    <textarea aria-label={label} value={work.lines[i]} onChange={e => change({ lines: work.lines.map((line, j) => i === j ? e.target.value : line) })} /></label>)}</div>;
  if (kind === 'word-stress') return <div aria-label="Ударение">{config.words!.map(word => {
    return <p key={word.id} className="letter-word" aria-label={word.text}>{[...new Intl.Segmenter('ru', { granularity: 'grapheme' }).segment(word.text.replace(/\u0301/g, ''))].map(({ segment: char, index: position }) => {
      return <button type="button" key={position} aria-label={`${word.text}: ${char}, позиция ${position + 1}`}
        aria-pressed={work.stresses[word.id] === position} className="letter"
        onClick={() => change({ stresses: { ...work.stresses, [word.id]: position } })}>{char + (work.stresses[word.id] === position ? '\u0301' : '')}</button>;
    })}</p>;
  })}</div>;
  if (kind === 'word-selection') return <WordSelection context={context} sourceTarget={sourceTarget} selected={work.selected} onChange={selected => change({ selected })} />;
  if (kind === 'morpheme-analysis') return <div>
    {toolsTarget && createPortal(<Toolbox groups={[{ id: 'morphemes', title: 'Части слова', content: <div className="morpheme-tools">{(Object.keys(partLabels) as MorphemeMark['partKind'][]).map(part =>
      <button type="button" key={part} aria-pressed={tool === part} onClick={() => setTool(part)}><MorphemeIcon kind={part} /><span>{partLabels[part]}</span></button>)}</div> }]} />, toolsTarget)}
    <WordSelection sourceTarget={sourceTarget} context={{ ...context, selectionMode: 'single' }} selected={work.selected} onChange={selected => {
      const unchanged = selected.length === work.selected.length && selected.every((ref, i) => sameToken(ref, work.selected[i]));
      change({ selected, marks: unchanged ? work.marks : [] });
    }} />
    {work.selected[0] && <Morphemes key={`${work.selected[0].sourceId}/${work.selected[0].startUtf16}`} text={wordText(work.selected[0])}
      tool={tool} marks={work.marks} onChange={marks => change({ marks })} />}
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

const partLabels = { prefix: 'приставка', root: 'корень', suffix: 'суффикс', ending: 'окончание' };
export function MorphemeIcon({ kind }: { kind: MorphemeMark['partKind'] }) {
  return <svg viewBox="0 0 64 32" preserveAspectRatio="none" aria-hidden="true" focusable="false"><path fill="none" stroke="currentColor" strokeWidth="2"
    d={{ prefix: 'M4 9 H58 V25', root: 'M4 27 C4 -5 60 -5 60 27', suffix: 'M4 27 L32 5 L60 27', ending: 'M8 3 H56 V29 H8 Z' }[kind]} /></svg>;
}
export function Toolbox({ groups }: { groups: readonly { id: string; title: string; content: import('react').ReactNode }[] }) {
  if (groups.length === 1) return <>{groups[0].content}</>;
  return <>{groups.map(group => <details key={group.id} open><summary>{group.title}</summary>{group.content}</details>)}</>;
}
function Morphemes({ text, marks, onChange, tool }: { text: string; marks: MorphemeMark[]; onChange: (marks: MorphemeMark[]) => void; tool: MorphemeMark['partKind'] }) {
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
  const [anchor, setAnchor] = useState<number | null>(null);
  const pointer = useRef<{ index: number; x: number; y: number; horizontal: boolean } | null>(null);
  const suppressClick = useRef(false);
  useEffect(() => {
    const move = (event: TouchEvent) => { if (pointer.current?.horizontal && event.cancelable) event.preventDefault(); };
    document.addEventListener('touchmove', move, { passive: false });
    return () => document.removeEventListener('touchmove', move);
  }, []);
  const applyRange = (from: number, to: number) => {
    const a = Math.min(from, to), b = Math.max(from, to);
    const mark = { startUtf16: a, lengthUtf16: b - a, partKind: tool };
    onChange([...marks.filter(m => !(m.startUtf16 < b && m.startUtf16 + m.lengthUtf16 > a)), mark]);
    setStart(a); setEnd(b);
  };
  return <fieldset><legend>Разбор слова: {text}</legend>
    <div className="annotated-word" aria-label="Буквы для разбора" style={{ '--letter-count': boundaries.length, width: `${boundaries.length}em` } as CSSProperties}
      onPointerDown={e => {
        const target = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-letter-index]');
        if (target) { suppressClick.current = false; pointer.current = { index: Number(target.dataset.letterIndex), x: e.clientX, y: e.clientY, horizontal: false }; }
      }}
      onPointerMove={e => {
        const p = pointer.current; if (!p) return;
        const dx = Math.abs(e.clientX - p.x), dy = Math.abs(e.clientY - p.y);
        if (!p.horizontal && dy > 8 && dy >= dx) { pointer.current = null; return; }
        if (dx > 8 && dx > dy) { p.horizontal = true; e.currentTarget.setPointerCapture(e.pointerId); }
      }}
      onPointerCancel={() => { pointer.current = null; }}
      onPointerUp={e => {
        const p = pointer.current; pointer.current = null;
        if (!p?.horizontal) return;
        suppressClick.current = true;
        const target = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLButtonElement>('[data-letter-index]');
        if (target && e.currentTarget.contains(target)) { const j = Number(target.dataset.letterIndex); applyRange(Math.min(p.index, j), boundaries[boundaries.indexOf(Math.max(p.index, j)) + 1]); setAnchor(null); }
      }}
      onClickCapture={e => { if (suppressClick.current) { suppressClick.current = false; e.stopPropagation(); e.preventDefault(); } }}
    >{boundaries.slice(0, -1).map((i, n) => <button type="button" className="letter" key={i}
      aria-label={`Буква ${text.slice(i, boundaries[n + 1])}, позиция ${n + 1}`} aria-pressed={anchor === i}
      onClick={() => { if (anchor === null) { setAnchor(i); applyRange(i, boundaries[n + 1]); } else { applyRange(Math.min(anchor, i), boundaries[boundaries.indexOf(Math.max(anchor, i)) + 1]); setAnchor(null); } }}
      data-letter-index={i}>{text.slice(i, boundaries[n + 1])}</button>)}
      {marks.map((m, i) => {
        const startIndex = boundaries.indexOf(m.startUtf16), endIndex = boundaries.indexOf(m.startUtf16 + m.lengthUtf16);
        return <span key={i} className={`morpheme-mark ${m.partKind}`} style={{ left: `${startIndex / boundaries.length * 100}%`, width: `${Math.max(1, endIndex - startIndex) / boundaries.length * 100}%` }}><MorphemeIcon kind={m.partKind} /></span>;
      })}
    </div>
    <label>Начало<select aria-label="Начало части слова" value={start} onChange={e => setStart(Number(e.target.value))}>
      {boundaries.map(i => <option key={i} value={i}>{i}: {text.slice(i) || 'конец'}</option>)}</select></label>
    <label>Конец<select aria-label="Конец части слова" value={end} onChange={e => setEnd(Number(e.target.value))}>
      {boundaries.map(i => <option key={i} value={i}>{i}: {text.slice(0, i) || 'начало'}</option>)}</select></label>
    <button type="button" onClick={() => apply(tool)}>Отметить: {partLabels[tool]}</button>
    <ol>{marks.map((m, i) => <li key={i}>{labels[m.partKind]}: {text.slice(m.startUtf16, m.startUtf16 + m.lengthUtf16) || 'нулевое'}
      <button type="button" aria-label={`Удалить отметку ${i + 1}`} onClick={() => onChange(marks.filter((_, j) => j !== i))}>Удалить отметку</button></li>)}</ol>
  </fieldset>;
}
