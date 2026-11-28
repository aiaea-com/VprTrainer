import { useEffect, useRef, useState } from 'react';
import { WORD_MIME } from '@vprtrainer/task-contracts';
import type { TokenRef, WordTaskContext } from '@vprtrainer/task-contracts';
import { words, resolveWord } from '@vprtrainer/text-source';
import { WordGesture, moveWord, selectWord } from './model.ts';

export function WordSelection({ context, selected, onChange }: {
  context: WordTaskContext; selected: readonly TokenRef[]; onChange: (value: TokenRef[]) => void;
}) {
  const gesture = useRef(new WordGesture());
  const [picked, setPicked] = useState<{ ref: TokenRef; raw: string }>();
  const [status, setStatus] = useState('Выберите слово или перетащите его в рабочую область.');
  const identity = `${context.snapshotId}/${context.testId}/${context.questionId}/${context.questionTypeId}`;
  useEffect(() => {
    gesture.current.cancel(); setPicked(undefined);
    return () => gesture.current.cancel();
  }, [identity]);
  const place = (ref: TokenRef) => {
    onChange(selectWord(selected, ref, context));
    setPicked(undefined); setStatus('Слово помещено в рабочую область.');
  };
  return <div className="word-task">
    <div className="source-text" aria-label="Текст для выбора слов">
      {context.sources.filter(s => context.sourceIds.includes(s.id)).map(source => {
        const parts = []; let position = 0;
        for (const word of words(source)) {
          parts.push(source.text.slice(position, word.startUtf16));
          parts.push(<button type="button" key={`${source.id}:${word.startUtf16}`} draggable
            className="word-token" aria-label={`Слово: ${word.text}`}
            onClick={() => {
              const raw = gesture.current.begin(context, word);
              if (raw) { setPicked({ ref: word, raw }); setStatus(`Выбрано: ${word.text}. Нажмите «Поместить слово».`); }
            }}
            onDragStart={event => {
              const raw = gesture.current.begin(context, word);
              if (!raw) { event.preventDefault(); return; }
              setPicked(undefined);
              event.dataTransfer.setData(WORD_MIME, raw);
              event.dataTransfer.effectAllowed = 'copy';
              event.dataTransfer.setDragImage(event.currentTarget, 0, 0);
              setStatus(`Перетаскивается слово: ${word.text}`);
            }}
            onDragEnd={() => { gesture.current.cancel(); setPicked(undefined); }}
          >{word.text}</button>);
          position = word.startUtf16 + word.lengthUtf16;
        }
        parts.push(source.text.slice(position));
        return <p key={source.id}>{parts}</p>;
      })}
    </div>
    <section className="drop-workspace" aria-label="Рабочая область"
      onDragOver={event => {
        if (event.dataTransfer.types.includes(WORD_MIME)) { event.preventDefault(); event.dataTransfer.dropEffect = 'copy'; }
      }}
      onDrop={event => {
        event.preventDefault();
        const ref = gesture.current.drop(event.dataTransfer.getData(WORD_MIME), context);
        setPicked(undefined);
        if (ref) place(ref); else setStatus('Перетаскивание отклонено. Выберите слово в текущем тексте.');
      }}>
      <h3>Выбранные слова</h3>
      {!selected.length && <p>Перетащите сюда целое слово.</p>}
      <ol>{selected.map((ref, index) => {
        const word = resolveWord(context.sources, ref)?.text ?? '';
        return <li key={`${ref.sourceId}:${ref.startUtf16}`}>
          <span data-testid="selected-word">{word}</span>
          <button type="button" aria-label={`Удалить ${word}`} onClick={() => onChange(selected.filter((_, i) => i !== index))}>Удалить</button>
          <button type="button" aria-label={`Поднять ${word}`} disabled={index === 0} onClick={() => onChange(moveWord(selected, index, -1))}>↑</button>
          <button type="button" aria-label={`Опустить ${word}`} disabled={index === selected.length - 1} onClick={() => onChange(moveWord(selected, index, 1))}>↓</button>
        </li>;
      })}</ol>
      <button type="button" disabled={!picked} onClick={() => {
        if (!picked) return;
        const ref = gesture.current.drop(picked.raw, context);
        if (ref) place(ref);
      }}>Поместить слово</button>
    </section>
    <p role="status" aria-live="polite">{status}</p>
  </div>;
}
