import { describe, expect, it } from "vitest";
import { CONSENT_STORAGE_KEY, readConsent, writeConsent } from "./consent";

function memoryStorage(initial: Record<string, string> = {}) {
  const values = new Map(Object.entries(initial));
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
  };
}

describe("analytics consent", () => {
  it("is unknown until the visitor chooses", () => {
    expect(readConsent(memoryStorage())).toBeNull();
    expect(readConsent(undefined)).toBeNull();
  });

  it("remembers the choice", () => {
    const storage = memoryStorage();
    writeConsent(storage, "granted");
    expect(readConsent(storage)).toBe("granted");
    writeConsent(storage, "denied");
    expect(readConsent(storage)).toBe("denied");
  });

  it("treats unexpected stored values as no choice", () => {
    expect(readConsent(memoryStorage({ [CONSENT_STORAGE_KEY]: "yes" }))).toBeNull();
  });

  it("asks again when storage is blocked", () => {
    const blocked = {
      getItem: () => {
        throw new Error("SecurityError");
      },
      setItem: () => {
        throw new Error("SecurityError");
      },
    };
    expect(() => writeConsent(blocked, "granted")).not.toThrow();
    expect(readConsent(blocked)).toBeNull();
  });
});
