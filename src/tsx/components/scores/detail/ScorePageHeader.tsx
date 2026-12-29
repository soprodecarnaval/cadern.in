import type { ReactNode } from "react";
import { downloadAs, scoreDownloadName } from "../../../../lib/scoreDownload";

export interface ScorePageHeaderProps {
  title: string;
  revisionNumber: number;
  badges?: ReactNode;
  /** Where the score sits, below the title. */
  context?: ReactNode;
  /** What the viewer can do with the score, on the left. */
  actions?: ReactNode;
  files: {
    // The score's own project, which names the downloaded files.
    projectTitle: string;
    msczUrl: string;
    musicXmlUrl: string | null;
  };
  /** Set apart from `actions`, after the downloads. */
  destructiveAction?: ReactNode;
}

/** Title and actions of a score, on its own page and inside a songbook. */
export function ScorePageHeader({
  title,
  revisionNumber,
  badges,
  context,
  actions,
  files,
  destructiveAction,
}: ScorePageHeaderProps) {
  const download = (label: string, url: string, extension: string) => {
    const filename = scoreDownloadName(
      { projectTitle: files.projectTitle, title, revisionNumber },
      extension,
    );
    return (
      <a
        className="btn btn-outline-secondary ds-button btn-sm"
        href={url}
        download={filename}
        onClick={(event) => {
          event.preventDefault();
          void downloadAs(url, filename);
        }}
      >
        {label}
      </a>
    );
  };
  return (
    <header>
      <div className="d-flex flex-wrap align-items-baseline gap-2 mb-1">
        <h2 className="mb-0">{title}</h2>
        <span className="text-muted">versão #{revisionNumber}</span>
        {badges}
      </div>
      {context && <p className="text-muted mb-2">{context}</p>}
      <div className="d-flex flex-wrap align-items-center justify-content-between gap-2 mb-3">
        <div className="d-flex flex-wrap gap-2">{actions}</div>
        <div className="d-flex flex-wrap gap-2">
          {download("Baixar .mscz", files.msczUrl, "mscz")}
          {files.musicXmlUrl && download("Baixar MusicXML", files.musicXmlUrl, "musicxml")}
          {destructiveAction}
        </div>
      </div>
    </header>
  );
}
