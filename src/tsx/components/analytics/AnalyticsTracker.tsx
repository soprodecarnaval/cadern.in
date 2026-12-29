import { useEffect, useRef, useState } from "react";
import { useLocation } from "react-router-dom";
import { app } from "../../../firebase";
import { ANALYTICS_PROVIDERS } from "../../../featureFlags";
import { ROUTE_PATTERNS } from "../../../lib/routes";
import {
  analyticsStorage,
  CONSENT_PROMPT_EVENT,
  readConsent,
  writeConsent,
  type AnalyticsConsent,
} from "../../../lib/analytics/consent";
import { connectCatalogLoadSink } from "../../../lib/analytics/catalogLoads";
import { clickParams, pageViewParams } from "../../../lib/analytics/events";
import { startProviders, type AnalyticsSink } from "../../../lib/analytics/providers";
import { ConsentBannerView } from "./ConsentBannerView";

const TOOL_NAMES = {
  firebase: "o Google Analytics",
  cloudflare: "o Cloudflare",
} as const;
const TOOLS = ANALYTICS_PROVIDERS.map((provider) => TOOL_NAMES[provider]);

/**
 * Measures page views and clicks on production, once the visitor accepts.
 * Renders nothing when the build has no analytics (`VITE_ANALYTICS`).
 */
export function AnalyticsTracker() {
  const { pathname } = useLocation();
  // Do not load third-party analytics on pages with one-time auth links.
  const authAction = pathname.replace(/\/+$/, "").toLowerCase() ===
    ROUTE_PATTERNS.passwordAction;
  if (authAction || ANALYTICS_PROVIDERS.length === 0) {
    return null;
  }
  return <ConsentedAnalytics />;
}

function ConsentedAnalytics() {
  const [consent, setConsent] = useState<AnalyticsConsent | null>(() =>
    readConsent(analyticsStorage()),
  );
  const [prompting, setPrompting] = useState(consent === null);
  const [sinks, setSinks] = useState<AnalyticsSink[]>([]);
  const started = useRef(false);
  const bannerRef = useRef<HTMLElement>(null);
  const focusBanner = useRef(false);

  // The footer's "Privacidade" asks again, moving focus to the banner.
  useEffect(() => {
    const prompt = () => {
      focusBanner.current = true;
      setPrompting(true);
    };
    window.addEventListener(CONSENT_PROMPT_EVENT, prompt);
    return () => window.removeEventListener(CONSENT_PROMPT_EVENT, prompt);
  }, []);
  useEffect(() => {
    if (prompting && focusBanner.current) {
      focusBanner.current = false;
      bannerRef.current?.focus();
    }
  }, [prompting]);

  useEffect(() => {
    if (consent !== "granted" || started.current) {
      return;
    }
    started.current = true;
    startProviders(app, ANALYTICS_PROVIDERS).then(setSinks, (error) => {
      console.warn("Analytics unavailable:", error);
    });
  }, [consent]);

  const location = useLocation();
  useEffect(() => {
    if (sinks.length === 0) {
      return;
    }
    // After the page has set its title.
    const timer = window.setTimeout(() => {
      const params = pageViewParams(location.pathname, document.title);
      sinks.forEach((sink) => sink.pageView(params));
    }, 0);
    return () => window.clearTimeout(timer);
  }, [sinks, location.pathname]);

  useEffect(() => {
    if (sinks.length === 0) {
      return;
    }
    const onClick = (event: MouseEvent) => {
      const params = clickParams(event.target, window.location);
      if (params) {
        sinks.forEach((sink) => sink.click(params));
      }
    };
    document.addEventListener("click", onClick, { capture: true });
    return () => document.removeEventListener("click", onClick, { capture: true });
  }, [sinks]);

  useEffect(() => {
    if (consent !== "granted" || sinks.length === 0) { return; }
    return connectCatalogLoadSink((result) => sinks.forEach((sink) => sink.catalogLoad(result)));
  }, [consent, sinks]);

  const choose = (choice: AnalyticsConsent) => {
    writeConsent(analyticsStorage(), choice);
    setPrompting(false);
    if (choice === "denied" && started.current) {
      // Loaded scripts can't be unloaded: start over without them.
      window.location.reload();
      return;
    }
    setConsent(choice);
  };

  return prompting ? (
    <ConsentBannerView
      ref={bannerRef}
      tools={TOOLS}
      onAccept={() => choose("granted")}
      onDecline={() => choose("denied")}
    />
  ) : null;
}
