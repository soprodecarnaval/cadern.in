import { getFirestore } from "firebase-admin/firestore";
import { HttpsError } from "firebase-functions/v2/https";

/** @param {unknown} value An untrusted Firestore document ID.
 * @return {boolean} Whether the value is a single document ID.
 */
export function isDocumentId(value: unknown): value is string {
  return typeof value === "string" && !!value && value !== "." &&
    value !== ".." && !value.includes("/") && !/^__.*__$/.test(value) &&
    Buffer.byteLength(value) <= 1500;
}

/** @param {string | undefined} callerUid The authenticated caller.
 * @param {unknown} data Project and new owner.
 */
export async function transferProjectOwnershipHandler(
  callerUid: string | undefined,
  data: unknown,
): Promise<void> {
  if (!callerUid) {
    throw new HttpsError("unauthenticated", "Sign in to transfer ownership.");
  }
  const { projectId, toUid } = (data ?? {}) as {
    projectId?: unknown; toUid?: unknown;
  };
  if (!isDocumentId(projectId) || !isDocumentId(toUid) || toUid === callerUid) {
    throw new HttpsError("invalid-argument", "Choose another project member.");
  }

  const db = getFirestore();
  const project = db.collection("projects").doc(projectId);
  const members = project.collection("members");
  const from = members.doc(callerUid);
  const to = members.doc(toUid);
  await db.runTransaction(async (tx) => {
    const [projectSnap, currentOwner, nextOwner] =
      await tx.getAll(project, from, to);
    if (!projectSnap.exists || projectSnap.get("deletedAt") ||
        currentOwner.get("role") !== "owner") {
      throw new HttpsError("permission-denied", "Only the owner can transfer.");
    }
    const role = nextOwner.get("role");
    if (role !== "admin" && role !== "editor" && role !== "reviewer") {
      throw new HttpsError("failed-precondition", "Choose a project member.");
    }
    tx.update(from, { role: "admin" });
    tx.update(to, { role: "owner" });
  });
}
