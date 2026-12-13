import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { WORD_MIME } from '@vprtrainer/task-contracts';
import type { WordTaskContext } from '@vprtrainer/task-contracts';
import { decodePayload, payloadRef, WordGesture } from './model.ts';

/** Shared document adapter: any same-page draggable may supply the JSON contract. */
export function PageDrag({ context, children }: { context: WordTaskContext; children: import('react').ReactNode }) {
  const [preview, setPreview] = useState<{ value: string; x: number; y: number } | null>(null);
  const scope = useRef<HTMLDivElement>(null);
  const current = useRef(context); current.current = context;
  useEffect(() => {
    const gesture = new WordGesture();
    let touch: { x: number; y: number; raw: string; element: HTMLElement; dragging: boolean; cancelled: boolean } | null = null;
    let suppressClick = false;
    const start = () => gesture.beginDocument(current.current);
    const end = () => { gesture.cancel(); setPreview(null); };
    const down = (e: PointerEvent) => {
      if (e.pointerType !== 'touch' || e.isPrimary === false) return;
      const element = (e.target as HTMLElement).closest<HTMLElement>('[data-drag-value]');
      if (element && scope.current?.contains(element)) touch = { x: e.clientX, y: e.clientY,
        raw: JSON.stringify({ type: 'string/word', value: element.dataset.dragValue }), element, dragging: false, cancelled: false };
    };
    const move = (e: PointerEvent) => {
      if (!touch || touch.cancelled) return;
      const dx = Math.abs(e.clientX - touch.x), dy = Math.abs(e.clientY - touch.y);
      if (!touch.dragging && dy > 8 && dy >= dx) { touch.cancelled = true; return; }
      if (!touch.dragging && dx > 8 && dx > dy) {
        touch.dragging = true; suppressClick = true; gesture.beginDocument(current.current);
        touch.element.setPointerCapture(e.pointerId);
      }
      if (!touch.dragging) return;
      if (e.cancelable) e.preventDefault();
      setPreview({ value: decodePayload(touch.raw)!.value, x: e.clientX, y: e.clientY });
      const area = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>('.content-area, .test-layout > section');
      if (area) { const box = area.getBoundingClientRect();
        if (e.clientY > box.bottom - 30) area.scrollTop += 12; else if (e.clientY < box.top + 30) area.scrollTop -= 12; }
    };
    const up = (e: PointerEvent) => {
      if (!touch || e.pointerType !== 'touch') return;
      if (touch?.dragging) {
        const target = document.elementFromPoint(e.clientX, e.clientY)?.closest('.drop-workspace');
        if (target && scope.current?.contains(target)) target.dispatchEvent(new CustomEvent('vpr-word-drop', { detail: touch.raw }));
        setTimeout(() => { suppressClick = false; }, 0);
      }
      touch = null; end();
    };
    const cancel = () => { touch = null; suppressClick = false; end(); };
    const pointerCancel = (e: PointerEvent) => { if (e.pointerType === 'touch') cancel(); };
    const click = (e: MouseEvent) => { if (suppressClick) { suppressClick = false; e.preventDefault(); e.stopPropagation(); } };
    const touchMove = (e: TouchEvent) => { if (touch?.dragging && e.cancelable) e.preventDefault(); };
    const escape = (e: KeyboardEvent) => { if (e.key === 'Escape') cancel(); };
    document.addEventListener('dragstart', start, true);
    document.addEventListener('dragend', end);
    document.addEventListener('pointerdown', down);
    document.addEventListener('pointermove', move);
    document.addEventListener('pointerup', up);
    document.addEventListener('pointercancel', pointerCancel);
    document.addEventListener('touchmove', touchMove, { passive: false });
    document.addEventListener('click', click, true);
    document.addEventListener('keydown', escape);
    window.addEventListener('blur', cancel);
    window.addEventListener('resize', cancel);
    return () => {
      gesture.cancel();
      document.removeEventListener('dragstart', start, true); document.removeEventListener('dragend', end);
      document.removeEventListener('pointerdown', down); document.removeEventListener('pointermove', move);
      document.removeEventListener('pointerup', up); document.removeEventListener('pointercancel', pointerCancel);
      document.removeEventListener('touchmove', touchMove); document.removeEventListener('click', click, true);
      document.removeEventListener('keydown', escape); window.removeEventListener('blur', cancel); window.removeEventListener('resize', cancel);
    };
  }, [context.snapshotId, context.testId]);
  return <div className="page-drag-scope" ref={scope}>{children}{preview && createPortal(
    <div className="drag-overlay" data-testid="drag-overlay" aria-hidden="true"
      style={{ left: preview.x + 14, top: preview.y + 14 }}>{preview.value}</div>, document.fullscreenElement ?? document.body)}</div>;
}

export function DraggableWords({ text, context, preserveValue = false }: { text: string; context: WordTaskContext; preserveValue?: boolean }) {
  const parts: import('react').ReactNode[] = []; let position = 0;
  for (const match of text.matchAll(/\p{L}[\p{L}\p{M}]*(?:[-'’]\p{L}[\p{L}\p{M}]*)*/gu)) {
    parts.push(text.slice(position, match.index));
    const raw = JSON.stringify({ type: 'string/word', value: match[0] });
    parts.push(<button type="button" key={match.index} draggable className="word-token" data-drag-value={match[0]}
      aria-label={`Слово: ${match[0]}`} onDragStart={event => {
        new WordGesture().beginDocument(context); event.dataTransfer.setData(WORD_MIME, raw);
        event.dataTransfer.setData('application/json', raw); event.dataTransfer.effectAllowed = 'copy';
        event.dataTransfer.setDragImage(event.currentTarget, 0, 0);
      }} onClick={() => {
        if (preserveValue) {
          new WordGesture().beginDocument(context);
          document.dispatchEvent(new CustomEvent('vpr-word-pick', { detail: raw })); return;
        }
        const ref = payloadRef(raw, context); if (ref) {
        const picked = new WordGesture().begin(context, ref);
        document.dispatchEvent(new CustomEvent('vpr-word-pick', { detail: picked }));
      } }}>{match[0]}</button>);
    position = match.index + match[0].length;
  }
  parts.push(text.slice(position)); return <>{parts}</>;
}
