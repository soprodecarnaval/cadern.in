import { useAuth } from "../../../auth";
import { FEATURE_FLAG_COLLAB_FLOW as collabEnabled } from "../../../featureFlags";
import { HelpPageView } from "./HelpPageView";
import type { ProfileTab } from "../account/ProfileModalView";
import { useDocumentTitle } from "../../components/navigation/useDocumentTitle";

export function HelpPage(props: {
  inboxCount: number;
  onOpenUserModal: (tab?: ProfileTab) => void;
}) {
  const { currentUser, logout } = useAuth();

  useDocumentTitle("Ajuda");

  return (
    <HelpPageView
      {...props}
      currentUser={currentUser}
      collabEnabled={collabEnabled}
      onSignOut={() => void logout()}
    />
  );
}
