import { useParams } from "react-router-dom";
import { useAuth } from "../../../../auth";
import * as db from "../../../../lib/db";
import { generateSongbookPdfs } from "../../../../lib/generateSongbookPdfs";
import { loadPinnedScores } from "../../../../lib/songbookScores";
import { useMemberRole } from "../../../../lib/useMemberRole";
import { ScoreCard } from "../../../components/scores/card/ScoreCard";
import { SongbookPrintSettingsSection } from "../../../components/songbooks/generation/SongbookPrintSettingsSection";
import { SongbookManagePageView } from "./SongbookManagePageView";
import { PlayableSongbookReader } from "../../../components/songbooks/reader/PlayableSongbookReader";
const services = {
  ...db, loadPinnedScores, generateSongbookPdfs,
  convertSongbook: (...args: Parameters<typeof import("../../../../lib/convertSongbookBrowser").convertSongbookInBrowser>) =>
    import("../../../../lib/convertSongbookBrowser").then(({ convertSongbookInBrowser }) => convertSongbookInBrowser(...args)),
};
const components = {
  ScoreCard,
  SongbookPrintSettingsSection,
  SongbookReader: PlayableSongbookReader,
};
export function SongbookManagePage() {
  const { slug } = useParams<{ slug: string }>();
  const role = useMemberRole(slug);
  const { currentUser } = useAuth();
  return (
    <SongbookManagePageView
      services={services}
      components={components}
      role={role}
      currentUser={currentUser}
    />
  );
}
