import type { FirebaseApp } from "firebase/app";
import { CLOUDFLARE_BEACON_TOKEN, type AnalyticsProvider } from "./config";
import type { ClickParams, PageViewParams } from "./events";

/** Where page views and clicks go once the visitor has accepted. */
export interface AnalyticsSink {
  pageView(params: PageViewParams): void;
  click(params: ClickParams): void;
}

/**
 * Starts the enabled providers. Firebase Analytics is loaded on demand, so
 * builds and visitors without it never download it. Cloudflare's beacon
 * counts page views by itself; it has no click events.
 */
export async function startProviders(
  app: FirebaseApp,
  providers: AnalyticsProvider[],
): Promise<AnalyticsSink[]> {
  const sinks: AnalyticsSink[] = [];
  if (providers.includes("cloudflare")) {
    loadCloudflareBeacon();
  }
  if (providers.includes("firebase") && app.options.measurementId) {
    const sink = await startFirebaseAnalytics(app);
    if (sink) {
      sinks.push(sink);
    }
  }
  return sinks;
}

async function startFirebaseAnalytics(app: FirebaseApp): Promise<AnalyticsSink | null> {
  const { initializeAnalytics, isSupported, logEvent, setConsent } = await import(
    "firebase/analytics"
  );
  if (!(await isSupported())) {
    return null;
  }
  // Measurement only: no advertising use of the data.
  setConsent({
    analytics_storage: "granted",
    ad_storage: "denied",
    ad_user_data: "denied",
    ad_personalization: "denied",
  });
  // Page views are sent by the app on each route change, not by gtag.
  const analytics = initializeAnalytics(app, {
    config: { send_page_view: false },
  });
  return {
    pageView: (params) =>
      logEvent(analytics, "page_view", {
        ...params,
        page_location: window.location.origin + params.page_path,
      }),
    click: (params) => logEvent(analytics, "click_element", { ...params }),
  };
}

function loadCloudflareBeacon(): void {
  if (document.querySelector("script[data-cf-beacon]")) {
    return;
  }
  const script = document.createElement("script");
  script.defer = true;
  script.src = "https://static.cloudflareinsights.com/beacon.min.js";
  script.setAttribute(
    "data-cf-beacon",
    JSON.stringify({ token: CLOUDFLARE_BEACON_TOKEN }),
  );
  document.body.appendChild(script);
}
