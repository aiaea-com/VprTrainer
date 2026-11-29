import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';

export function MobileFullscreen({ headerTarget }: { headerTarget: HTMLElement | null }) {
  const [mobile, setMobile] = useState(false), [portrait, setPortrait] = useState(false);
  const [fullscreen, setFullscreen] = useState(false), [failed, setFailed] = useState(false);
  useEffect(() => {
    const coarse = matchMedia('(any-pointer: coarse)'), orientation = matchMedia('(orientation: portrait)');
    const read = () => {
      const isMobile = coarse.matches && navigator.maxTouchPoints > 0;
      setMobile(isMobile); setPortrait(orientation.matches); setFullscreen(!!document.fullscreenElement);
      if (isMobile && orientation.matches && document.fullscreenElement === document.documentElement) {
        void document.exitFullscreen().catch(() => { /* Native/browser exit remains available. */ });
      }
    };
    read(); coarse.addEventListener('change', read); orientation.addEventListener('change', read);
    document.addEventListener('fullscreenchange', read);
    return () => { coarse.removeEventListener('change', read); orientation.removeEventListener('change', read);
      document.removeEventListener('fullscreenchange', read); };
  }, []);
  const supported = document.fullscreenEnabled && typeof document.documentElement.requestFullscreen === 'function';
  const control = fullscreen
    ? !mobile && <button type="button" onClick={() => {
      setFailed(false); void document.exitFullscreen().catch(() => setFailed(true));
    }}>Выйти из полноэкранного режима</button>
    : (!mobile || !portrait) && supported && <button type="button" onClick={() => {
      setFailed(false); void document.documentElement.requestFullscreen().catch(() => setFailed(true));
    }}>На весь экран</button>;
  const rotate = mobile && portrait, unsupported = mobile && !portrait && !supported && !fullscreen;
  return <>
    {headerTarget && createPortal(control, headerTarget)}
    {(rotate || unsupported || failed) && <div className="mobile-display">
      {rotate && <p role="status">Для удобства поверните устройство горизонтально</p>}
      {unsupported && <p>Полноэкранный режим недоступен в этом браузере.</p>}
      {failed && <p role="status">Полноэкранный режим недоступен. Можно продолжить в обычном режиме.</p>}
    </div>}
  </>;
}
