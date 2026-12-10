import { useParams } from "react-router-dom";
import * as db from "../../../../lib/db";
import { useMemberRole } from "../../../../lib/useMemberRole";
import { generateSongbookPdfs } from "../../../../lib/generateSongbookPdfs";
import { loadPinnedScores } from "../../../../lib/songbookScores";
import { recordSongbookAccess } from "../../../../lib/songbookAccess";
import { SongbookPageView } from "./SongbookPageView";
import { PlayableSongbookReader } from "../../../components/songbooks/reader/PlayableSongbookReader";
const services = { ...db, loadPinnedScores, generateSongbookPdfs, recordSongbookAccess };
const components = { SongbookReader: PlayableSongbookReader };
export function SongbookPage() {
  const { slug } = useParams<{ slug: string }>();
  const role = useMemberRole(slug);
  return (
    <SongbookPageView
      services={services}
      components={components}
      role={role}
    />
  );
}
