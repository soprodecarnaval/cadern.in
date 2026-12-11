import { parseAnalyticsProviders } from "./lib/analytics/config";

/** Analytics providers for this build; never against the emulators. */
export const ANALYTICS_PROVIDERS =
  import.meta.env.VITE_USE_EMULATORS === "true"
    ? []
    : parseAnalyticsProviders(import.meta.env.VITE_ANALYTICS);

export const FEATURE_FLAG_COLLAB_FLOW =
  import.meta.env.VITE_FEATURE_FLAG_COLLAB_FLOW === "true";

const browserUpload = import.meta.env.VITE_FEATURE_FLAG_BROWSER_UPLOAD;
export const BROWSER_UPLOAD_MODE =
  browserUpload === "default" ? "default" :
    browserUpload === "beta" || browserUpload === "true" ? "beta" : "off";
export const FEATURE_FLAG_BROWSER_UPLOAD = BROWSER_UPLOAD_MODE !== "off";

// Smart formatting (040–041): experimental, and only where the browser upload is on.
export const FEATURE_FLAG_SMART_FORMATTING =
  FEATURE_FLAG_BROWSER_UPLOAD && import.meta.env.VITE_FEATURE_FLAG_SMART_FORMATTING === "true";

// Tuba adaptation to bombardino and tuba Eb (016), only where the browser upload is on.
export const FEATURE_FLAG_LOW_BRASS_ADAPTATION =
  FEATURE_FLAG_BROWSER_UPLOAD && import.meta.env.VITE_FEATURE_FLAG_LOW_BRASS_ADAPTATION === "true";

export const FEATURE_FLAG_CUSTOM_AUTH_EMAIL =
  import.meta.env.VITE_FEATURE_FLAG_CUSTOM_AUTH_EMAIL === "true" &&
  import.meta.env.VITE_USE_EMULATORS !== "true";
