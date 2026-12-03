// Pure rules for finding copied scores and replacing them with references to
// their original (findDuplicateScores.ts, dedupScores.ts).
import { createHash } from "node:crypto";
import { DOMParser, XMLSerializer } from "@xmldom/xmldom";
import { strFromU8, unzipSync } from "fflate";
import { REVISION_ID_TAG, SCORE_ID_TAG } from "../../../src/lib/msczIdentity";

/** How alike two .mscz files are, strongest first. */
export interface ScoreFingerprints {
  /** The file's bytes. */
  exact: string;
  /** The root score, ignoring the cadern.in identity stamp. */
  content: string;
  /** The root score, ignoring every metaTag (composer, lyricist, source…). */
  music: string;
}

const sha = (data: string | Uint8Array) =>
  createHash("sha256").update(data).digest("hex").slice(0, 16);

const rootScoreXml = (files: Record<string, Uint8Array>): string => {
  const name = Object.keys(files).find(
    (n) => n.endsWith(".mscx") && !n.startsWith("Excerpts/"),
  );
  if (!name) {
    throw new Error("Not a MuseScore file: no .mscx found inside the archive");
  }
  return strFromU8(files[name]);
};

/**
 * Stamping re-serializes the score, so the XML is parsed and serialized the
 * same way before hashing, and whitespace between tags is ignored.
 */
export function scoreFingerprints(mscz: Uint8Array): ScoreFingerprints {
  const xml = rootScoreXml(unzipSync(mscz));
  const normalized = (drop: (name: string | null) => boolean) => {
    const document = new DOMParser().parseFromString(xml, "application/xml");
    for (const node of Array.from(document.getElementsByTagName("metaTag"))) {
      if (drop(node.getAttribute("name"))) {
        node.parentNode?.removeChild(node);
      }
    }
    return new XMLSerializer().serializeToString(document).replace(/>\s+</g, "><");
  };
  return {
    exact: sha(mscz),
    content: sha(normalized((n) => n === SCORE_ID_TAG || n === REVISION_ID_TAG)),
    music: sha(normalized(() => true)),
  };
}

export interface DedupRevision {
  revisionId: string;
  isLatest: boolean;
  fp?: ScoreFingerprints;
}

export interface DedupScore {
  id: string;
  projectId: string;
  title: string;
  /** ISO 8601, so it sorts as text. */
  createdAt: string;
  latestRevisionId: string;
  revisions: DedupRevision[];
}

export interface Merge {
  copy: DedupScore;
  original: DedupScore;
  level: "content" | "music";
}

export interface Skip {
  copy: string;
  original: string;
  reason: "excluded" | "latest revisions differ musically";
}

const latestFingerprints = (score: DedupScore) =>
  score.revisions.find((r) => r.isLatest)?.fp;

/**
 * In each group of scores sharing music, the oldest is the original. A newer
 * score is merged into it only if their latest revisions match, ignoring the
 * identity stamp ("content") or all metaTags ("music"), so a copy that was
 * changed after copying stays its own score.
 */
export function decideMerges(
  groups: DedupScore[][],
  excluded: ReadonlySet<string> = new Set(),
): { merges: Merge[]; skipped: Skip[] } {
  const merges: Merge[] = [];
  const skipped: Skip[] = [];
  for (const group of groups) {
    const [original, ...copies] = [...group].sort((a, b) =>
      a.createdAt.localeCompare(b.createdAt),
    );
    const originalFp = latestFingerprints(original);
    for (const copy of copies) {
      const fp = latestFingerprints(copy);
      const level =
        !fp || !originalFp
          ? null
          : fp.content === originalFp.content
            ? "content"
            : fp.music === originalFp.music
              ? "music"
              : null;
      if (excluded.has(copy.id) || excluded.has(original.id)) {
        skipped.push({ copy: copy.id, original: original.id, reason: "excluded" });
      } else if (!level) {
        skipped.push({
          copy: copy.id,
          original: original.id,
          reason: "latest revisions differ musically",
        });
      } else {
        merges.push({ copy, original, level });
      }
    }
  }
  return { merges, skipped };
}

export type SongbookEntry =
  | { type: "score"; scoreId: string; order: number; index: number }
  | { type: "section"; title: string; order: number };

export interface SongbookContent {
  entries: SongbookEntry[];
  pins: Record<string, string>;
}

export interface SongbookRewrite {
  entries: SongbookEntry[];
  pins: Record<string, string>;
  swaps: { from: string; to: string; pin: string }[];
  /** Copies whose original the songbook already has. */
  dropped: { scoreId: string; index: number }[];
}

/**
 * The songbook's entries and pins with each copy replaced by its original,
 * pinned to the original's latest revision, in the copy's place and number.
 * An original already in the songbook keeps its own pin and the copy's entry
 * is dropped. `null` when the songbook uses no copy.
 */
export function rewriteSongbook(
  content: SongbookContent,
  originalOf: ReadonlyMap<string, { id: string; latestRevisionId: string }>,
): SongbookRewrite | null {
  const isCopy = (e: SongbookEntry) => e.type === "score" && originalOf.has(e.scoreId);
  if (!content.entries.some(isCopy)) {
    return null;
  }
  const pins = { ...content.pins };
  const present = new Set(
    content.entries.flatMap((e) => (e.type === "score" && !isCopy(e) ? [e.scoreId] : [])),
  );
  const rewrite: SongbookRewrite = { entries: [], pins, swaps: [], dropped: [] };
  for (const entry of [...content.entries].sort((a, b) => a.order - b.order)) {
    const original = entry.type === "score" ? originalOf.get(entry.scoreId) : undefined;
    if (entry.type !== "score" || !original) {
      rewrite.entries.push(entry);
      continue;
    }
    delete pins[entry.scoreId];
    if (present.has(original.id)) {
      rewrite.dropped.push({ scoreId: entry.scoreId, index: entry.index });
      continue;
    }
    present.add(original.id);
    pins[original.id] = original.latestRevisionId;
    rewrite.swaps.push({ from: entry.scoreId, to: original.id, pin: original.latestRevisionId });
    rewrite.entries.push({ ...entry, scoreId: original.id });
  }
  return rewrite;
}
