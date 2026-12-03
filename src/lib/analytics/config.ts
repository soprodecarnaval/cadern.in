/**
 * Which analytics providers a build turns on, from `VITE_ANALYTICS`: a
 * comma-separated list of `firebase` and `cloudflare`. Only the production
 * deploy sets it (`firebase` unless the `ANALYTICS` variable says otherwise),
 * so local, emulator and staging builds send nothing.
 */
export type AnalyticsProvider = "firebase" | "cloudflare";

const PROVIDERS: readonly AnalyticsProvider[] = ["firebase", "cloudflare"];

export function parseAnalyticsProviders(
  value: string | undefined,
): AnalyticsProvider[] {
  const requested = (value ?? "")
    .split(",")
    .map((name) => name.trim().toLowerCase());
  return PROVIDERS.filter((provider) => requested.includes(provider));
}

/** Cloudflare Web Analytics' public site token (formerly in index.html). */
export const CLOUDFLARE_BEACON_TOKEN = "2f70f7544c3f4a55840c14d4adbc7730";
