import Markdown from 'react-markdown';
import { Children, createContext, useContext } from 'react';
import type { ReactNode } from 'react';

type InlineSlot = { text: string; mount: (node: HTMLSpanElement | null) => void };
const SlotContext = createContext<InlineSlot | null>(null);
const TextContext = createContext<((text: string) => ReactNode) | undefined>(undefined);
function Paragraph({ children }: { children?: ReactNode }) {
  const slot = useContext(SlotContext);
  const renderText = useContext(TextContext);
  return <p>{Children.map(children, child => {
    if (renderText && typeof child === 'string') return renderText(child);
    if (!slot || typeof child !== 'string' || !child.includes(slot.text)) return child;
    const position = child.indexOf(slot.text);
    return <>{child.slice(0, position)}<span className="context-source" ref={slot.mount} />{child.slice(position + slot.text.length)}</>;
  })}</p>;
}

/** Never execute raw HTML or fetch remote images, links, SVG or scripts. */
export function SafeMarkdown({ children, inlineSlot, renderText }: { children: string; inlineSlot?: InlineSlot; renderText?: (text: string) => ReactNode }) {
  return <TextContext.Provider value={renderText}><SlotContext.Provider value={inlineSlot ?? null}><div className="safe-markdown"><Markdown skipHtml
    urlTransform={url => /^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/.test(url) && url.length <= 65536 ? url : ''}
    components={{ p: Paragraph, a: ({ children }) => <span>{children}</span>, img: ({ src, alt }) =>
      typeof src === 'string' && src.startsWith('data:image/png;base64,')
        ? <img src={src} alt={alt ?? ''} /> : <span>{alt ?? ''}</span> }}
  >{children}</Markdown></div></SlotContext.Provider></TextContext.Provider>;
}
