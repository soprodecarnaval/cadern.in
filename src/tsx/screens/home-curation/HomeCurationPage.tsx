import { useEffect, useState } from "react";
import { useAuth } from "../../../auth";
import { getCurationDraft, saveCuration } from "../../../lib/featuredSongbooks";
import { useCaderninUid } from "../../../lib/siteIdentity";
import { Page } from "../../atoms/Page";
import { NotFoundPage } from "../not-found/NotFoundPage";
import { HomeCurationPageView, type CurationState } from "./HomeCurationPageView";

export function HomeCurationPage() {
  const { currentUser } = useAuth();
  const caderninUid = useCaderninUid(!!currentUser);
  if (!currentUser) { return <NotFoundPage />; }
  if (caderninUid === undefined) {
    return <Page><p role="status">Carregando…</p></Page>;
  }
  return currentUser.uid === caderninUid ? <HomeCurationEditor /> : <NotFoundPage />;
}

function HomeCurationEditor() {
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<CurationState>({ status: "loading" });

  useEffect(() => {
    let active = true;
    getCurationDraft().then(
      (draft) => { if (active) { setState({ status: "ready", ...draft }); } },
      () => { if (active) { setState({ status: "error" }); } },
    );
    return () => { active = false; };
  }, [attempt]);

  return (
    <HomeCurationPageView
      state={state}
      onSave={saveCuration}
      onRetry={() => {
        setState({ status: "loading" });
        setAttempt((previous) => previous + 1);
      }}
    />
  );
}
