import type { ReactNode } from 'react';

export function Panel({ title, children }: { title: string; children: ReactNode }) {
  return <section className="rounded-xl border border-slate-300 bg-white p-6 shadow-sm">
    <h2 className="mb-4 text-xl font-semibold">{title}</h2>{children}
  </section>;
}
export { SafeMarkdown } from './SafeMarkdown.tsx';
