import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { WORD_MIME } from '@vprtrainer/task-contracts';
import type { TokenRef, WordTaskContext } from '@vprtrainer/task-contracts';
import { resolveWord } from '@vprtrainer/text-source';
import { WordGesture, moveWord, selectWord } from './model.ts';
import { DraggableWords } from './PageDrag.tsx';

export function WordSelection({ context, selected, onChange, sourceTarget }: {
  context: WordTaskContext; selected: readonly TokenRef[]; onChange: (value: TokenRef[]) => void;
  sourceTarget?: HTMLElement | null;
}) {
  const workspace = useRef<HTMLElement | null>(null);
  const [picked, setPicked] = useState<string>();
  const [status, setStatus] = useState('Выберите слово или перетащите его в рабочую область.');
  const identity = `${context.snapshotId}/${context.testId}/${context.questionId}/${context.questionTypeId}`;
  const current = useRef({ context, selected, onChange }); current.current = { context, selected, onChange };
  const place = (raw: string) => {
    const { context, selected, onChange } = current.current;
    const ref = new WordGesture().drop(raw, context); setPicked(undefined);
    if (ref) { onChange(selectWord(selected, ref, context)); setStatus('Слово помещено в рабочую область.'); }
    else setStatus('Перетащите слово с этой страницы.');
  };
  useEffect(() => {
    setPicked(undefined);
    const pick = (e: Event) => setPicked((e as CustomEvent<string>).detail);
    const drop = (e: Event) => place((e as CustomEvent<string>).detail);
    document.addEventListener('vpr-word-pick', pick); workspace.current?.addEventListener('vpr-word-drop', drop);
    const element = workspace.current;
    return () => { document.removeEventListener('vpr-word-pick', pick); element?.removeEventListener('vpr-word-drop', drop); };
  }, [identity]);
  const sourceView = <span className="source-text" aria-label="Текст для выбора слов">
    {context.sources.filter(s => context.sourceIds.includes(s.id)).map(source =>
      <span key={source.id}><DraggableWords text={source.text} context={context} />{' '}</span>)}
  </span>;
  return <div className="word-task">
    {sourceTarget ? createPortal(sourceView, sourceTarget) : sourceView}
    <section ref={workspace} className="drop-workspace" aria-label="Рабочая область"
      onDragOver={event => {
        if ([WORD_MIME, 'application/json'].some(type => event.dataTransfer.types.includes(type))) {
          event.preventDefault(); event.dataTransfer.dropEffect = 'copy';
        }
      }} onDrop={event => { event.preventDefault(); place(event.dataTransfer.getData(WORD_MIME) || event.dataTransfer.getData('application/json')); }}>
      <h3>Выбранные слова</h3>
      {!selected.length && <p>Перетащите сюда целое слово.</p>}
      <ol>{selected.map((ref, index) => {
        const word = resolveWord(context.sources, ref)?.text ?? '';
        return <li key={`${ref.sourceId}:${ref.startUtf16}:${ref.value ?? ''}`}>
          <span data-testid="selected-word"><DraggableWords text={word} context={context} /></span>
          <button type="button" aria-label={`Удалить ${word}`} onClick={() => onChange(selected.filter((_, i) => i !== index))}>Удалить</button>
          <button type="button" aria-label={`Поднять ${word}`} disabled={index === 0} onClick={() => onChange(moveWord(selected, index, -1))}>↑</button>
          <button type="button" aria-label={`Опустить ${word}`} disabled={index === selected.length - 1} onClick={() => onChange(moveWord(selected, index, 1))}>↓</button>
        </li>;
      })}</ol>
      <button type="button" disabled={!picked} onClick={() => { if (picked) place(picked); }}>Поместить слово</button>
    </section>
    <p role="status" aria-live="polite">{status}</p>
  </div>;
}
