import { useAuth } from "../../../auth";
import { FEATURE_FLAG_COLLAB_FLOW as collabEnabled } from "../../../featureFlags";
import { AboutPageView } from "./AboutPageView";
import type { ProfileTab } from "../account/ProfileModalView";
import { useDocumentTitle } from "../../components/navigation/useDocumentTitle";

export function AboutPage(props: {
  inboxCount: number;
  onOpenUserModal: (tab?: ProfileTab) => void;
}) {
  const { currentUser, logout } = useAuth();

  useDocumentTitle("Sobre");

  return (
    <AboutPageView
      {...props}
      currentUser={currentUser}
      collabEnabled={collabEnabled}
      onSignOut={() => void logout()}
    />
  );
}
