import { useEffect, useState } from 'react';

export type ScreenLayout = { mobile: boolean; vertical: boolean };
export function readScreenLayout(previous: ScreenLayout = { mobile: false, vertical: true }): ScreenLayout {
  const mobile = matchMedia('(any-pointer: coarse)').matches && navigator.maxTouchPoints > 0;
  if (!mobile) return { mobile: false, vertical: false };
  let width = screen.width, height = screen.height;
  const type = screen.orientation?.type;
  if (Number.isFinite(width) && width > 0 && Number.isFinite(height) && height > 0) {
    // Some engines expose natural-orientation dimensions even after rotation.
    if (type?.startsWith('portrait') && width > height || type?.startsWith('landscape') && width < height)
      [width, height] = [height, width];
    return { mobile, vertical: width < height };
  }
  return { mobile, vertical: type?.startsWith('portrait') ? true : type?.startsWith('landscape') ? false : previous.vertical };
}
export function useScreenLayout(): ScreenLayout {
  const [layout, setLayout] = useState<ScreenLayout>(() => readScreenLayout());
  useEffect(() => {
    const coarse = matchMedia('(any-pointer: coarse)');
    const read = () => setLayout(previous => readScreenLayout(previous));
    coarse.addEventListener('change', read); screen.orientation?.addEventListener('change', read);
    window.addEventListener('orientationchange', read); window.addEventListener('resize', read);
    document.addEventListener('fullscreenchange', read);
    return () => {
      coarse.removeEventListener('change', read); screen.orientation?.removeEventListener('change', read);
      window.removeEventListener('orientationchange', read); window.removeEventListener('resize', read);
      document.removeEventListener('fullscreenchange', read);
    };
  }, []);
  useEffect(() => {
    document.documentElement.dataset.areaDirection = layout.vertical ? 'vertical' : 'horizontal';
  }, [layout.vertical]);
  return layout;
}
