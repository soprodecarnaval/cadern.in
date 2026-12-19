import { useAuth } from "../../../auth";
import { FEATURE_FLAG_COLLAB_FLOW as collabEnabled } from "../../../featureFlags";
import { ContributePageView } from "./ContributePageView";
import type { ProfileTab } from "../account/ProfileModalView";
import { useDocumentTitle } from "../../components/navigation/useDocumentTitle";

export function ContributePage(props: {
  inboxCount: number;
  onOpenUserModal: (tab?: ProfileTab) => void;
}) {
  const { currentUser, logout } = useAuth();

  useDocumentTitle("Contribua");

  return (
    <ContributePageView
      {...props}
      currentUser={currentUser}
      collabEnabled={collabEnabled}
      onSignOut={() => void logout()}
    />
  );
}
