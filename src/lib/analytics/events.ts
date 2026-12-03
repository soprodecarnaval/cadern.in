import { matchRoutes } from "react-router-dom";
import { ROUTE_PATTERNS } from "../routes";

/**
 * What a page view and a click report. Values are cut to GA4's 100-character
 * parameter limit, and nothing typed into fields is ever read.
 */
export interface PageViewParams {
  page_path: string;
  /** The route pattern, e.g. `/:slug/:songbookSlug`, to group pages. */
  page_route: string;
  page_title: string;
}

export interface ClickParams {
  element_type: string;
  element_label: string;
  /** Links only: where it goes, without query string or hash. */
  link_url?: string;
  page_path: string;
  page_route: string;
}

const MAX_PARAM_LENGTH = 100;

const ROUTES = Object.values(ROUTE_PATTERNS).map((path) => ({ path }));

/** The route pattern a path matches, or `(not found)`. */
export function pageRoute(pathname: string): string {
  const matches = matchRoutes(ROUTES, pathname);
  return matches?.[matches.length - 1]?.route.path ?? "(not found)";
}

export function pageViewParams(pathname: string, title: string): PageViewParams {
  return {
    page_path: clip(pathname),
    page_route: pageRoute(pathname),
    page_title: clip(title),
  };
}

const CLICKABLE = [
  "a[href]",
  "button",
  "summary",
  "[role='button']",
  "[role='link']",
  "[role='tab']",
  "[role='menuitem']",
  "[role='option']",
  "input[type='checkbox']",
  "input[type='radio']",
  "input[type='submit']",
  "input[type='button']",
].join(",");

/**
 * The click to report for an event target: the nearest control around it,
 * or null when the click wasn't on one or a wrapper opts out with
 * `data-analytics-ignore`. `data-analytics-label` replaces a label that
 * could carry personal data, such as the account menu's user name.
 */
export function clickParams(
  target: EventTarget | null,
  location: { origin: string; pathname: string },
): ClickParams | null {
  if (typeof Element === "undefined" || !(target instanceof Element)) {
    return null;
  }
  const element = target.closest(CLICKABLE);
  if (!element || element.closest("[data-analytics-ignore]")) {
    return null;
  }
  const params: ClickParams = {
    element_type: element.getAttribute("role") ?? elementType(element),
    element_label: clip(labelOf(element)) || "(sem rótulo)",
    page_path: clip(location.pathname),
    page_route: pageRoute(location.pathname),
  };
  const href = element instanceof HTMLAnchorElement ? element.getAttribute("href") : null;
  if (href) {
    params.link_url = clip(linkUrl(href, location.origin));
  }
  return params;
}

function elementType(element: Element): string {
  const tag = element.tagName.toLowerCase();
  if (tag === "a") {
    return "link";
  }
  if (tag === "input") {
    return element.getAttribute("type") ?? "input";
  }
  return tag;
}

function labelOf(element: Element): string {
  const named = element.closest("[data-analytics-label]");
  const text =
    named?.getAttribute("data-analytics-label") ??
    element.getAttribute("aria-label") ??
    labelledBy(element) ??
    (element instanceof HTMLInputElement ? inputLabel(element) : null) ??
    element.textContent ??
    element.getAttribute("title") ??
    "";
  return text.replace(/\s+/g, " ").trim();
}

function labelledBy(element: Element): string | null {
  const ids = element.getAttribute("aria-labelledby");
  if (!ids) {
    return null;
  }
  const text = ids
    .split(/\s+/)
    .map((id) => element.ownerDocument.getElementById(id)?.textContent ?? "")
    .join(" ")
    .trim();
  return text || null;
}

function inputLabel(input: HTMLInputElement): string | null {
  const label = input.labels?.[0]?.textContent?.trim();
  return label || input.getAttribute("value") || null;
}

function linkUrl(href: string, origin: string): string {
  try {
    const url = new URL(href, origin);
    return url.origin === origin ? url.pathname : `${url.origin}${url.pathname}`;
  } catch {
    return href;
  }
}

function clip(value: string): string {
  return value.length > MAX_PARAM_LENGTH ? value.slice(0, MAX_PARAM_LENGTH) : value;
}
