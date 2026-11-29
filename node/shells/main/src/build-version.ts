export type UpdateStatus = 'current' | 'available' | 'unknown';

export async function checkSpaVersion(commit: string, request: typeof fetch = fetch): Promise<UpdateStatus> {
  try {
    const response = await request('/index.html', { method: 'HEAD', cache: 'no-store', signal: AbortSignal.timeout(5000) });
    const etag = response.headers.get('ETag');
    if (!response.ok || !/^[a-f0-9]{40}$/.test(commit) || !etag || !/^"[a-f0-9]{40}"$/.test(etag)) return 'unknown';
    return etag === `"${commit}"` ? 'current' : 'available';
  } catch { return 'unknown'; }
}
