import Markdown from 'react-markdown';

/** Never execute raw HTML or fetch remote images, links, SVG or scripts. */
export function SafeMarkdown({ children }: { children: string }) {
  return <div className="safe-markdown"><Markdown skipHtml
    urlTransform={url => /^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/.test(url) && url.length <= 65536 ? url : ''}
    components={{ a: ({ children }) => <span>{children}</span>, img: ({ src, alt }) =>
      typeof src === 'string' && src.startsWith('data:image/png;base64,')
        ? <img src={src} alt={alt ?? ''} /> : <span>{alt ?? ''}</span> }}
  >{children}</Markdown></div>;
}
