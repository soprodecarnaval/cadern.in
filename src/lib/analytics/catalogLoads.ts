import { ANALYTICS_PROVIDERS } from "../../featureFlags";
import { analyticsStorage, readConsent } from "./consent";

/** Both `firestore` and `unavailable` mean the Firestore fallback ran. */
export type CatalogLoadResult = "storage" | "firestore" | "unavailable";
type CatalogLoadSink = (result: CatalogLoadResult) => void;

let sink: CatalogLoadSink | undefined;
const pending: CatalogLoadResult[] = [];

export function trackCatalogLoad(result: CatalogLoadResult): void {
  if (!ANALYTICS_PROVIDERS.includes("firebase") ||
    readConsent(analyticsStorage()) !== "granted") { return; }
  if (sink) {
    send(sink, result);
  } else if (pending.length < 10) {
    // The first load may finish before the dynamically imported SDK is ready.
    pending.push(result);
  }
}

export function connectCatalogLoadSink(sendResult: CatalogLoadSink): () => void {
  sink = sendResult;
  const queued = pending.splice(0);
  if (readConsent(analyticsStorage()) === "granted") {
    for (const result of queued) { send(sendResult, result); }
  }
  return () => { if (sink === sendResult) { sink = undefined; } };
}

function send(sendResult: CatalogLoadSink, result: CatalogLoadResult): void {
  try {
    sendResult(result);
  } catch {
    // Analytics must not change the data source or the outcome of a load.
  }
}
