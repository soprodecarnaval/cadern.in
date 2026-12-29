/**
 * The visitor's analytics choice (LGPD): nothing is measured until they
 * accept, and the choice is remembered in this browser.
 */
export type AnalyticsConsent = "granted" | "denied";

export const CONSENT_STORAGE_KEY = "cadernin.analyticsConsent";

/** Dispatched on `window` to show the consent banner again (footer link). */
export const CONSENT_PROMPT_EVENT = "cadernin:analytics-consent-prompt";

export function analyticsStorage(): Storage | undefined {
  try {
    return window.localStorage;
  } catch {
    return undefined;
  }
}

export function readConsent(
  storage: Pick<Storage, "getItem"> | undefined,
): AnalyticsConsent | null {
  try {
    const value = storage?.getItem(CONSENT_STORAGE_KEY);
    return value === "granted" || value === "denied" ? value : null;
  } catch {
    // Storage blocked (private mode, disabled cookies): ask again.
    return null;
  }
}

export function writeConsent(
  storage: Pick<Storage, "setItem"> | undefined,
  consent: AnalyticsConsent,
): void {
  try {
    storage?.setItem(CONSENT_STORAGE_KEY, consent);
  } catch {
    // Not remembered; the banner shows again next visit.
  }
}

export function requestConsentPrompt(): void {
  window.dispatchEvent(new Event(CONSENT_PROMPT_EVENT));
}
