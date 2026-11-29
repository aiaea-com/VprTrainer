import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { WORD_MIME } from '@vprtrainer/task-contracts';
import type { TokenRef, WordTaskContext } from '@vprtrainer/task-contracts';
import { words, resolveWord } from '@vprtrainer/text-source';
import { WordGesture, moveWord, selectWord } from './model.ts';

export function WordSelection({ context, selected, onChange, sourceTarget }: {
  context: WordTaskContext; selected: readonly TokenRef[]; onChange: (value: TokenRef[]) => void;
  sourceTarget?: HTMLElement | null;
}) {
  const gesture = useRef(new WordGesture());
  const touch = useRef<{ x: number; y: number; ref: TokenRef; raw?: string; cancelled?: boolean } | undefined>(undefined);
  const workspace = useRef<HTMLElement | null>(null);
  const [picked, setPicked] = useState<{ ref: TokenRef; raw: string }>();
  const [status, setStatus] = useState('Выберите слово или перетащите его в рабочую область.');
  const identity = `${context.snapshotId}/${context.testId}/${context.questionId}/${context.questionTypeId}`;
  useEffect(() => {
    // Pointer capture alone cannot prevent a later vertical native-pan takeover.
    // Suppress touch scrolling only after this editor has locked a horizontal drag.
    const move = (event: TouchEvent) => { if (touch.current?.raw && event.cancelable) event.preventDefault(); };
    document.addEventListener('touchmove', move, { passive: false });
    return () => { document.removeEventListener('touchmove', move); touch.current = undefined; };
  }, [identity]);
  useEffect(() => {
    gesture.current.cancel(); setPicked(undefined);
    return () => gesture.current.cancel();
  }, [identity]);
  const place = (ref: TokenRef) => {
    onChange(selectWord(selected, ref, context));
    setPicked(undefined); setStatus('Слово помещено в рабочую область.');
  };
  const SourceContainer = sourceTarget ? 'span' : 'div';
  const SourceParagraph = sourceTarget ? 'span' : 'p';
  const sourceView = <SourceContainer className="source-text" aria-label="Текст для выбора слов">
      {context.sources.filter(s => context.sourceIds.includes(s.id)).map(source => {
        const parts = []; let position = 0;
        for (const word of words(source)) {
          parts.push(source.text.slice(position, word.startUtf16));
          parts.push(<button type="button" key={`${source.id}:${word.startUtf16}`} draggable
            className="word-token" aria-label={`Слово: ${word.text}`}
            onPointerDown={e => { if (e.pointerType === 'touch') touch.current = { x: e.clientX, y: e.clientY, ref: word }; }}
            onPointerMove={e => {
              const t = touch.current; if (!t || t.cancelled || e.pointerType !== 'touch') return;
              const dx = Math.abs(e.clientX - t.x), dy = Math.abs(e.clientY - t.y);
              if (!t.raw && dy > 8 && dy >= dx) { t.cancelled = true; return; }
              if (!t.raw && dx > 8 && dx > dy) {
                t.raw = gesture.current.begin(context, t.ref) ?? undefined;
                e.currentTarget.setPointerCapture(e.pointerId); setStatus(`Перетаскивается слово: ${word.text}`);
              }
              if (t.raw) {
                e.preventDefault();
                const area = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>('.content-area, .test-layout > section');
                if (area) { const box = area.getBoundingClientRect(); if (e.clientY > box.bottom - 30) area.scrollTop += 12; else if (e.clientY < box.top + 30) area.scrollTop -= 12; }
              }
            }}
            onPointerUp={e => {
              const t = touch.current; touch.current = undefined;
              if (!t?.raw) return;
              const target = document.elementFromPoint(e.clientX, e.clientY);
              const ref = target && workspace.current?.contains(target) ? gesture.current.drop(t.raw, context) : null;
              gesture.current.cancel(); if (ref) place(ref);
            }}
            onPointerCancel={() => { touch.current = undefined; gesture.current.cancel(); }}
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
        return <SourceParagraph key={source.id}>{parts}</SourceParagraph>;
      })}
    </SourceContainer>;
  return <div className="word-task">
    {sourceTarget ? createPortal(sourceView, sourceTarget) : sourceView}
    <section ref={workspace} className="drop-workspace" aria-label="Рабочая область"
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
