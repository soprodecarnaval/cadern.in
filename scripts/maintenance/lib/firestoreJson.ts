// Firestore values as JSON for local backups, with the types JSON can't hold
// tagged so a restore can rebuild them exactly.
import { DocumentReference, GeoPoint, Timestamp } from "firebase-admin/firestore";

export type TaggedValue =
  | { __type: "timestamp"; seconds: number; nanoseconds: number }
  | { __type: "ref"; path: string }
  | { __type: "geo"; latitude: number; longitude: number }
  | { __type: "bytes"; base64: string };

export function encodeFirestoreValue(value: unknown): unknown {
  if (value instanceof Timestamp) {
    return { __type: "timestamp", seconds: value.seconds, nanoseconds: value.nanoseconds };
  }
  if (value instanceof DocumentReference) {
    return { __type: "ref", path: value.path };
  }
  if (value instanceof GeoPoint) {
    return { __type: "geo", latitude: value.latitude, longitude: value.longitude };
  }
  if (value instanceof Uint8Array) {
    return { __type: "bytes", base64: Buffer.from(value).toString("base64") };
  }
  if (Array.isArray(value)) {
    return value.map(encodeFirestoreValue);
  }
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => [k, encodeFirestoreValue(v)]),
    );
  }
  return value;
}
