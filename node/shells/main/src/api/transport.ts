let observeVersion: ((response: Response) => void) | undefined;
export function setApiVersionObserver(observer: (response: Response) => void) { observeVersion = observer; }

/** All application API responses, including errors, pass through release observation. */
export async function fetchApi(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const response = await fetch(input, init);
  observeVersion?.(response);
  return response;
}
