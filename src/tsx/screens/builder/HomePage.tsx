import { useSearchParams } from "react-router-dom";
import { useAuth } from "../../../auth";
import { FEATURE_FLAG_COLLAB_FLOW as collabEnabled } from "../../../featureFlags";
import * as storage from "../../../lib/builderStorage";
import { useCollectionContext } from "../../../useCollectionContext";
import { HomePageView } from "./HomePageView";
import { SaveSongbookModal } from "./dialogs/SaveSongbookModal";
import { ScoreCard as Card } from "../../components/scores/card/ScoreCard";
const components = { Card, SaveSongbookModal };
export function HomePage(props: { onRequestLogin: () => void }) {
  const { currentUser } = useAuth();
  const collection = useCollectionContext();
  const [params] = useSearchParams();
  return (
    <HomePageView
      {...props}
      currentUser={currentUser}
      collection={collection}
      storage={storage}
      collabEnabled={collabEnabled}
      components={components}
      initialCollapsed={params.has("pesquisar") ? "right" : null}
    />
  );
}
