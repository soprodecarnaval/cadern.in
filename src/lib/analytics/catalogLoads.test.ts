import { afterEach, describe, expect, it, vi } from "vitest";
import { connectCatalogLoadSink, trackCatalogLoad } from "./catalogLoads";

vi.mock("../../featureFlags", () => ({ ANALYTICS_PROVIDERS: ["firebase"] }));

afterEach(() => { vi.unstubAllGlobals(); });

describe("catalog load analytics", () => {
  it("doesn't replay loads from before consent but keeps consented loads until the SDK is ready", () => {
    const getItem = vi.fn().mockReturnValue(null);
    vi.stubGlobal("window", { localStorage: { getItem } });
    trackCatalogLoad("storage");
    getItem.mockReturnValue("granted");
    trackCatalogLoad("firestore");
    const send = vi.fn();
    const disconnect = connectCatalogLoadSink(send);
    trackCatalogLoad("storage");
    getItem.mockReturnValue("denied");
    trackCatalogLoad("unavailable");
    disconnect();

    expect(send.mock.calls).toEqual([["firestore"], ["storage"]]);
  });
});
