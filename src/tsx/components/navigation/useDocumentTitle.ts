import { useEffect } from "react";

const SITE_NAME = "cadern.in";

/**
 * The tab title for a page, most specific part first:
 * `documentTitle("Carnaval 2027", "Carnaval BH")` is
 * "Carnaval 2027 · Carnaval BH · cadern.in". Missing parts, such as data still
 * loading, are left out.
 */
export function documentTitle(...parts: (string | null | undefined)[]): string {
  return [...parts.filter((part): part is string => !!part?.trim()), SITE_NAME].join(" · ");
}

/**
 * Shows `documentTitle(...parts)` while the page is open. Without any part,
 * such as while loading, it leaves the title alone: the page's default, or
 * one set by a child like `NotFoundPage`.
 */
export function useDocumentTitle(...parts: (string | null | undefined)[]) {
  const title = parts.some((part) => part?.trim()) ? documentTitle(...parts) : null;
  useEffect(() => {
    if (title === null) {
      return;
    }
    const previous = document.title;
    document.title = title;
    return () => {
      document.title = previous;
    };
  }, [title]);
}
