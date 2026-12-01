import type { ComponentProps } from "react";
import { useAuth } from "../../../../auth";
import { saveSongbookPrintSettings } from "../../../../lib/db";
import { createSongbookCoverPreview } from "../../../../lib/pdfPreview";
import { saveSongbookCovers } from "../../../../lib/songbookCovers";
import { SongbookPrintSettingsSectionView } from "./SongbookPrintSettingsSectionView";

const services = {
  saveSongbookPrintSettings,
  saveSongbookCovers,
  createCoverPreview: createSongbookCoverPreview,
};

export function SongbookPrintSettingsSection(
  props: Omit<ComponentProps<typeof SongbookPrintSettingsSectionView>, "currentUser" | "services">,
) {
  const { currentUser } = useAuth();
  return <SongbookPrintSettingsSectionView {...props} currentUser={currentUser} services={services} />;
}
