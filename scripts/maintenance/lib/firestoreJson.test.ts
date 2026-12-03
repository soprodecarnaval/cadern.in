import { getFirestore, GeoPoint, Timestamp } from "firebase-admin/firestore";
import { initializeApp } from "firebase-admin/app";
import { describe, expect, it } from "vitest";
import { encodeFirestoreValue } from "./firestoreJson";

describe("encodeFirestoreValue", () => {
  it("tags Firestore types, including nested ones", () => {
    const db = getFirestore(initializeApp({ projectId: "demo-cadernin" }, "firestore-json-test"));
    expect(
      encodeFirestoreValue({
        createdAt: new Timestamp(1700000000, 5),
        ref: db.doc("scores/a"),
        at: new GeoPoint(-19.9, -43.9),
        raw: new Uint8Array([1, 2]),
        list: [{ deletedAt: null, n: 1 }],
      }),
    ).toEqual({
      createdAt: { __type: "timestamp", seconds: 1700000000, nanoseconds: 5 },
      ref: { __type: "ref", path: "scores/a" },
      at: { __type: "geo", latitude: -19.9, longitude: -43.9 },
      raw: { __type: "bytes", base64: "AQI=" },
      list: [{ deletedAt: null, n: 1 }],
    });
  });

  it("leaves plain values alone", () => {
    expect(encodeFirestoreValue("x")).toBe("x");
    expect(encodeFirestoreValue(null)).toBeNull();
  });
});
