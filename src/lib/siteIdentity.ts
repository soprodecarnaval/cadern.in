import { doc, getDoc, onSnapshot } from "firebase/firestore";
import { useEffect, useState } from "react";
import { parseCaderninUid, SITE_IDENTITY_PATH } from "../../functions/src/siteIdentity";
import { db } from "../firebase";

const identityRef = () => doc(db, SITE_IDENTITY_PATH);

export async function getCaderninUid(): Promise<string | null> {
  const snapshot = await getDoc(identityRef());
  return parseCaderninUid(snapshot.get("caderninUid"));
}

// undefined is loading; null is missing, invalid, or not confirmed by the
// server. Only the callable grants permission, using its own current read.
export function useCaderninUid(enabled = true): string | null | undefined {
  const [uid, setUid] = useState<string | null>();
  useEffect(() => {
    if (!enabled) {
      setUid(undefined);
      return;
    }
    return onSnapshot(identityRef(), { includeMetadataChanges: true }, (snapshot) => {
      if (snapshot.metadata.fromCache) {
        setUid((previous) => previous === undefined && !snapshot.exists() ? undefined : null);
        return;
      }
      setUid(parseCaderninUid(snapshot.get("caderninUid")));
    }, () => { setUid(null); });
  }, [enabled]);
  return enabled ? uid : undefined;
}
