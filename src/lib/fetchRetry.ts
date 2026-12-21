type FetchFile = (url: string, init?: RequestInit) => Promise<Response>;

export type RetryOptions = {
  signal?: AbortSignal;
  fetchFile?: FetchFile;
  attempts?: number;
  delayMs?: number;
};

const wait = (ms: number, signal?: AbortSignal) => new Promise<void>((resolve, reject) => {
  const timer = setTimeout(() => { signal?.removeEventListener("abort", stop); resolve(); }, ms);
  const stop = () => { clearTimeout(timer); reject(signal!.reason as Error); };
  signal?.addEventListener("abort", stop, { once: true });
});

/**
 * Fetch and read a response, again from the start when the request, a server
 * (5xx) response or `read` fails, e.g. on a truncated download (“Content-Length
 * … exceeds response Body”). The last attempt's response or error is final.
 */
export async function fetchWithRetry<T>(
  url: string,
  read: (response: Response) => Promise<T>,
  { signal, fetchFile = fetch, attempts = 3, delayMs = 500 }: RetryOptions = {},
): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    signal?.throwIfAborted();
    try {
      const response = await fetchFile(url, { signal });
      if (response.status >= 500 && attempt < attempts) {throw new Error(`HTTP ${response.status}`);}
      return await read(response);
    } catch (error) {
      signal?.throwIfAborted();
      if (attempt >= attempts || !(error instanceof Error) || error.name === "AbortError") {throw error;}
      await wait(delayMs * attempt, signal);
    }
  }
}
