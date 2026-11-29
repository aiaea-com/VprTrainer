import { useEffect, useState } from 'react';

export function MobileFullscreen() {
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
  if (!mobile) return null;
  return <div className="mobile-display" aria-label="Режим экрана">
    {portrait ? <p role="status">Для удобства поверните устройство горизонтально</p>
      : fullscreen ? <button type="button" onClick={() => { void document.exitFullscreen().catch(() => setFailed(true)); }}>Выйти из полноэкранного режима</button>
        : document.fullscreenEnabled && typeof document.documentElement.requestFullscreen === 'function'
          ? <button type="button" onClick={() => {
            setFailed(false); void document.documentElement.requestFullscreen().catch(() => setFailed(true));
          }}>На весь экран</button> : <p>Полноэкранный режим недоступен в этом браузере.</p>}
    {failed && <p role="status">Полноэкранный режим недоступен. Можно продолжить в обычном режиме.</p>}
  </div>;
}
