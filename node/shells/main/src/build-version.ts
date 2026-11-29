export type UpdateStatus = 'current' | 'available' | 'unknown';

const commitTag = (response: Response) => {
  const etag = response.headers.get('ETag');
  return etag && /^"[a-f0-9]{40}"$/.test(etag) ? etag.slice(1, -1) : undefined;
};

export function createSpaVersionMonitor(commit: string, report: (status: UpdateStatus) => void,
  reload: () => void, storage: Pick<Storage, 'getItem' | 'setItem'>,
  request: typeof fetch = fetch, now: () => number = Date.now) {
  let generation = 0;
  const observe = (response: Response) => {
    const target = commitTag(response);
    if (!target || !/^[a-f0-9]{40}$/.test(commit)) return;
    generation++;
    report(target === commit ? 'current' : 'available');
    if (target === commit) return;
    try {
      const last = JSON.parse(storage.getItem('vprtrainer.spaReload') ?? 'null');
      const time = now();
      const targets: string[] = Array.isArray(last?.targets) ? last.targets : [];
      if (targets.includes(target) || (typeof last?.at === 'number' && time - last.at < 60000)) return;
      storage.setItem('vprtrainer.spaReload', JSON.stringify({ targets: [...targets, target], at: time }));
      reload();
    } catch { /* No usable guard storage: do not risk an automatic reload loop. */ }
  };
  return { observe, check: async () => {
    const current = ++generation;
    try {
      const response = await request('/index.html', { method: 'HEAD', cache: 'no-store', signal: AbortSignal.timeout(5000) });
      if (current !== generation) return;
      if (response.ok && commitTag(response)) observe(response); else report('unknown');
    } catch { if (current === generation) report('unknown'); }
  } };
}
