import { deleteApp, initializeApp } from "firebase-admin/app";
import type { Auth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { configureSiteIdentity, requireCaderninUid, SITE_IDENTITY_PATH } from "../../scripts/lib/siteIdentity";

if (!process.env.FIRESTORE_EMULATOR_HOST) {
  throw new Error("Run npm run test:migrations; cloud access is forbidden");
}
const app = initializeApp({ projectId: "demo-cadernin" }, "site-identity-tests");
const db = getFirestore(app);
const identity = db.doc(SITE_IDENTITY_PATH);
const getUser = vi.fn();
const auth = { getUser } as unknown as Auth;

afterAll(() => deleteApp(app));
beforeEach(async () => {
  await identity.delete();
  getUser.mockReset().mockResolvedValue({ disabled: false, emailVerified: true });
});

describe("site identity administration", () => {
  it("bootstraps only on execution and is idempotent", async () => {
    await expect(configureSiteIdentity(db, auth, { uid: "old", execute: false }))
      .resolves.toBe("bootstrap");
    await expect(requireCaderninUid(db)).rejects.toThrow("Missing or invalid");
    await expect(configureSiteIdentity(db, auth, { uid: "old", execute: true }))
      .resolves.toBe("bootstrap");
    await expect(configureSiteIdentity(db, auth, { uid: "old", execute: true }))
      .resolves.toBe("unchanged");
    expect((await identity.get()).data()).toEqual({ caderninUid: "old" });
  });

  it("rotates only from the expected UID and preserves membership", async () => {
    await identity.set({ caderninUid: "old" });
    const member = db.doc("projects/unchanged/members/old");
    await member.set({ role: "owner" });
    try {
      for (const replace of [undefined, "stale"]) {
        await expect(configureSiteIdentity(db, auth, { uid: "new", replace, execute: true }))
          .rejects.toThrow("does not match --replace");
      }
      await expect(configureSiteIdentity(db, auth, { uid: "new", replace: "old", execute: false }))
        .resolves.toBe("rotate");
      expect(await requireCaderninUid(db)).toBe("old");
      await expect(configureSiteIdentity(db, auth, { uid: "new", replace: "old", execute: true }))
        .resolves.toBe("rotate");
      expect(await requireCaderninUid(db)).toBe("new");
      expect((await member.get()).data()).toEqual({ role: "owner" });
    } finally {
      await member.delete();
    }
  });

  it("rejects unusable UIDs and unverified or disabled accounts", async () => {
    await expect(configureSiteIdentity(db, auth, { uid: "bad/uid", execute: true }))
      .rejects.toThrow("Invalid Firebase UID");
    for (const user of [{ emailVerified: false }, { emailVerified: true, disabled: true }]) {
      getUser.mockResolvedValueOnce(user);
      await expect(configureSiteIdentity(db, auth, { uid: "new", execute: true }))
        .rejects.toThrow("enabled and email-verified");
    }
    expect((await identity.get()).exists).toBe(false);
  });
});
