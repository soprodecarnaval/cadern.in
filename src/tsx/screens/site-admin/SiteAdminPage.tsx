import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { httpsCallable } from "firebase/functions";
import { ADMIN_SECTIONS, type AdminData, type AdminSection } from "../../../../functions/src/siteAdminData";
import { useAuth } from "../../../auth";
import { functions } from "../../../firebase";
import { ADMIN_SECTION_SLUGS } from "../../../lib/routes";
import { useCaderninUid } from "../../../lib/siteIdentity";
import { SiteAdminPageView, type SiteAdminState } from "./SiteAdminPageView";

const listSiteAdminData = httpsCallable<{ section: AdminSection }, AdminData>(functions, "listSiteAdminData");

export function SiteAdminPage() {
  const { currentUser, authReady } = useAuth();
  const caderninUid = useCaderninUid(!!currentUser);
  const [params] = useSearchParams();
  const slug = params.get("secao");
  const section = ADMIN_SECTIONS.find((name) => ADMIN_SECTION_SLUGS[name] === slug) ?? "scores";
  if (!authReady || (currentUser && caderninUid === undefined)) {
    return <SiteAdminPageView section={section} state={{ status: "checking" }} />;
  }
  if (!currentUser || currentUser.uid !== caderninUid) {
    return <SiteAdminPageView section={section} state={{ status: "denied" }} />;
  }
  return <SiteAdminSection key={`${currentUser.uid}:${section}`} section={section} />;
}

function SiteAdminSection({ section }: { section: AdminSection }) {
  const [state, setState] = useState<SiteAdminState>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    void listSiteAdminData({ section }).then(({ data }) => {
      if (active) { setState({ status: "ready", data }); }
    }, (error: unknown) => {
      if (!active) { return; }
      const code = (error as { code?: string } | null)?.code;
      setState({
        status: code === "functions/permission-denied" || code === "functions/unauthenticated" ?
          "denied" : "error",
      });
    });
    return () => { active = false; };
  }, [section, attempt]);

  return <SiteAdminPageView section={section} state={state} onRetry={() => {
    setState({ status: "loading" });
    setAttempt((previous) => previous + 1);
  }} />;
}
