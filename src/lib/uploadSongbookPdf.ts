import { getDownloadURL, ref, uploadBytesResumable } from "firebase/storage";
import type { SongbookDoc } from "../../types/docs";
import type { Instrument } from "../../types/instrument";
import { storage } from "../firebase";
import type { WithId } from "./db";
import { slugify } from "./slugify";

export async function uploadSongbookPdf(
  songbook: WithId<SongbookDoc>,
  publicationId: string,
  instrument: Instrument,
  pdf: Blob,
  progress: (percent: number) => void,
): Promise<string> {
  const { projectId, id, currentRevisionId, slug } = songbook;
  const file = `${slug}-${slugify(instrument)}.pdf`;
  const path = `projects/${projectId}/songbookPdfs/${id}/${currentRevisionId}/${publicationId}/${file}`;
  const fileRef = ref(storage, path);
  const upload = uploadBytesResumable(fileRef, pdf, {
    contentType: "application/pdf",
    contentDisposition: `attachment; filename="${file}"`,
  });
  upload.on("state_changed", ({ bytesTransferred, totalBytes }) => {
    progress(Math.floor(100 * bytesTransferred / totalBytes));
  });
  await upload;
  return getDownloadURL(fileRef);
}
