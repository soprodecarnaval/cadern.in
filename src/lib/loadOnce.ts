/** Share an in-flight or successful load, but let the next caller retry a failure. */
export function loadOnce<T>(load: () => Promise<T>): () => Promise<T> {
  let result: Promise<T> | undefined;
  return () => {
    result ??= Promise.resolve().then(load).catch((error: unknown) => {
      result = undefined;
      throw error;
    });
    return result;
  };
}
