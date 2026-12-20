import { useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { httpsCallable } from "firebase/functions";
import {
  ADMIN_SECTIONS, type AdminData, type AdminSection, type AdminSongbookUnpublishResult,
} from "../../../../functions/src/siteAdminData";
import { useAuth } from "../../../auth";
import { functions } from "../../../firebase";
import { ADMIN_SECTION_SLUGS, siteAdminPath } from "../../../lib/routes";
import { useCaderninUid } from "../../../lib/siteIdentity";
import { SiteAdminPageView, type SiteAdminState } from "./SiteAdminPageView";

const listSiteAdminData = httpsCallable<{ section: AdminSection }, AdminData>(functions, "listSiteAdminData");
const unpublishSiteAdminSongbook = httpsCallable<{ songbookId: string }, AdminSongbookUnpublishResult>(
  functions, "unpublishSiteAdminSongbook",
);

export function SiteAdminPage() {
  const { currentUser, authReady } = useAuth();
  const caderninUid = useCaderninUid(!!currentUser);
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const slug = params.get("secao");
  const section = ADMIN_SECTIONS.find((name) => ADMIN_SECTION_SLUGS[name] === slug) ?? "scores";
  const onSectionChange = (next: AdminSection) => void navigate(siteAdminPath(next));
  if (!authReady || (currentUser && caderninUid === undefined)) {
    return <SiteAdminPageView section={section} state={{ status: "checking" }} onSectionChange={onSectionChange} />;
  }
  if (!currentUser || currentUser.uid !== caderninUid) {
    return <SiteAdminPageView section={section} state={{ status: "denied" }} onSectionChange={onSectionChange} />;
  }
  return <SiteAdminSection key={currentUser.uid} section={section} onSectionChange={onSectionChange} />;
}

function SiteAdminSection({ section, onSectionChange }: {
  section: AdminSection;
  onSectionChange: (section: AdminSection) => void;
}) {
  const [result, setResult] = useState<{ section: AdminSection; state: SiteAdminState } | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    setResult(null);
    const finish = (state: SiteAdminState) => {
      if (active) { setResult({ section, state }); }
    };
    void listSiteAdminData({ section }).then(({ data }) => {
      finish({ status: "ready", data });
    }, (error: unknown) => {
      const code = (error as { code?: string } | null)?.code;
      finish({
        status: code === "functions/permission-denied" || code === "functions/unauthenticated" ?
          "denied" : "error",
      });
    });
    return () => { active = false; };
  }, [section, attempt]);

  async function unpublishSongbook(songbookId: string) {
    const { data: { updatedAt } } = await unpublishSiteAdminSongbook({ songbookId });
    setResult((current) => {
      if (current?.state.status !== "ready" || current.state.data.section !== "songbooks") {
        return current;
      }
      return {
        section: current.section,
        state: {
          status: "ready",
          data: {
            section: "songbooks",
            rows: current.state.data.rows.map((row) => row.id === songbookId ?
              { ...row, published: false, date: updatedAt } : row),
          },
        },
      };
    });
  }

  // Keep the tabs mounted so moving between sections doesn't reset focus.
  const state: SiteAdminState = result?.section === section ? result.state : { status: "loading" };
  return (
    <SiteAdminPageView section={section} state={state} onSectionChange={onSectionChange}
      onUnpublishSongbook={unpublishSongbook}
      onRetry={() => {
        setResult(null);
        setAttempt((previous) => previous + 1);
      }} />
  );
}
