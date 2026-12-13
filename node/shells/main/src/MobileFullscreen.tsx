import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useScreenLayout } from './screen-layout.ts';

export function MobileFullscreen({ headerTarget }: { headerTarget: HTMLElement | null }) {
  const { mobile, vertical: portrait } = useScreenLayout();
  const [fullscreen, setFullscreen] = useState(false), [failed, setFailed] = useState(false);
  useEffect(() => {
    const read = () => {
      setFullscreen(!!document.fullscreenElement);
      if (mobile && portrait && document.fullscreenElement === document.documentElement) {
        void document.exitFullscreen().catch(() => { /* Native/browser exit remains available. */ });
      }
    };
    read();
    document.addEventListener('fullscreenchange', read);
    return () => { document.removeEventListener('fullscreenchange', read); };
  }, [mobile, portrait]);
  const supported = document.fullscreenEnabled && typeof document.documentElement.requestFullscreen === 'function';
  const control = fullscreen
    ? !mobile && <button type="button" onClick={() => {
      setFailed(false); void document.exitFullscreen().catch(() => setFailed(true));
    }}>Выйти из полноэкранного режима</button>
    : (!mobile || !portrait) && supported && <button type="button" onClick={() => {
      setFailed(false); void document.documentElement.requestFullscreen().catch(() => setFailed(true));
    }}>На весь экран</button>;
  const unsupported = mobile && !supported && !fullscreen;
  return <>
    {headerTarget && createPortal(control, headerTarget)}
    {(unsupported || failed) && <div className="mobile-display">
      {unsupported && <p>Полноэкранный режим недоступен в этом браузере.</p>}
      {failed && <p role="status">Полноэкранный режим недоступен. Можно продолжить в обычном режиме.</p>}
    </div>}
  </>;
}
