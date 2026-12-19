import { articleCards } from "../../../articles";
import { useAuth } from "../../../auth";
import { FEATURE_FLAG_COLLAB_FLOW as collabEnabled } from "../../../featureFlags";
import { ArticlesPageView } from "./ArticlesPageView";
import type { ProfileTab } from "../account/ProfileModalView";
import { useDocumentTitle } from "../../components/navigation/useDocumentTitle";

export function ArticlesPage(props: {
  inboxCount: number;
  onOpenUserModal: (tab?: ProfileTab) => void;
}) {
  const { currentUser, logout } = useAuth();

  useDocumentTitle("Artigos");

  return (
    <ArticlesPageView
      {...props}
      articles={articleCards}
      currentUser={currentUser}
      collabEnabled={collabEnabled}
      onSignOut={() => void logout()}
    />
  );
}
