import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import AdmZip from "adm-zip";
import { DOMParser, XMLSerializer } from "@xmldom/xmldom";
import type { Element as XmlElement, Node as XmlNode } from "@xmldom/xmldom";
import type { Instrument } from "../../types/instrument";
import {
  isMscoreMutexCrash,
  withIsolatedMscoreEnvironment,
} from "./mscoreEnvironment";
import { copyMsczWithMeta, type MetadataTags } from "./msczMeta";
import { assertSupportedMscz, readScoreXml } from "./msczArchive";
import { readMsczIdentity } from "./msczIdentity";
import { buildPartBasenames, safeFilename } from "../../src/lib/partFiles";
import { ExportError } from "./exportError";
import {
  METAJSON_VERSION,
  type Metajson,
  type MetajsonPart,
} from "../../types/metajson";

export interface SelectedPart {
  id: string;
  name: string;
  scoreIndex: number;
  instrument: Instrument;
}

export interface RunExportOptions {
  mscorePath: string;
  msczPath: string;
  title: string;
  selectedParts: SelectedPart[];
  metadata: MetadataTags;
  destinationDirectory: string;
  /** Replace files already in the destination instead of refusing. */
  overwrite?: boolean;
  /** Apply pocket-songbook `<Style>` overrides to staged part `.mscz` files. Defaults to false. */
  pocketStyle?: boolean;
  /** Minimum MuseScore `<spatium>` (in mm) to enforce on staged part `.mscz` files when set. */
  minSpatium?: number;
}

export interface ExportResult {
  directory: string;
  files: string[];
}

interface SplitParts {
  parts: string[];
  partsBin: string[];
}

const parseJsonOutput = <T>(stdout: string): T => {
  const start = stdout.indexOf("{");
  const end = stdout.lastIndexOf("}");
  if (start === -1 || end === -1) {
    throw new Error("Unexpected MuseScore output (no JSON found)");
  }
  return JSON.parse(stdout.slice(start, end + 1)) as T;
};

const splitScoreParts = (mscorePath: string, msczPath: string): SplitParts => {
  let stdout: string;
  try {
    stdout = withIsolatedMscoreEnvironment((env) =>
      execFileSync(mscorePath, ["-F", "--score-parts", msczPath], {
        encoding: "utf8",
        env,
        maxBuffer: 256 * 1024 * 1024,
      }),
    );
  } catch (error) {
    const processStdout = (error as { stdout?: string | Buffer }).stdout;
    stdout = Buffer.isBuffer(processStdout)
      ? processStdout.toString("utf8")
      : (processStdout ?? "");
  }
  const result = parseJsonOutput<SplitParts>(stdout);
  if (
    !Array.isArray(result.parts) ||
    !Array.isArray(result.partsBin) ||
    result.parts.length !== result.partsBin.length
  ) {
    throw new Error("Unexpected MuseScore parts output");
  }
  return result;
};

export { buildPartBasenames, safeFilename } from "../../src/lib/partFiles";

const runConversionJob = (
  mscorePath: string,
  jobPath: string,
): void => {
  try {
    execFileSync(mscorePath, ["-F", "-j", jobPath], {
      stdio: "pipe",
      maxBuffer: 32 * 1024 * 1024,
    });
  } catch (error) {
    if (!isMscoreMutexCrash(error)) {
      throw error;
    }
  }
};

const assertGeneratedAssets = (
  directory: string,
  title: string,
  partBasenames: string[],
): void => {
  const files = fs.readdirSync(directory);
  const requiredMidi = [title, ...partBasenames].map((name) => `${name}.midi`);
  const missingMidi = requiredMidi.filter((name) => !files.includes(name));
  const missingSvg = partBasenames.filter(
    (basename) =>
      !files.some(
        (name) =>
          name === `${basename}.svg` ||
          (name.startsWith(`${basename}-`) && name.endsWith(".svg")),
      ),
  );
  const missing = [...missingMidi, ...missingSvg];
  if (missing.length > 0) {
    throw new ExportError(
      "EXPORT_ASSETS_MISSING",
      `MuseScore did not generate: ${missing.join(", ")}. ` +
        `Generated files: ${files.join(", ") || "none"}`,
      { missing },
    );
  }
};

const normalizeGeneratedFilenames = (directory: string): void => {
  for (const name of fs.readdirSync(directory)) {
    const normalized = name.normalize("NFC");
    if (normalized !== name) {
      fs.renameSync(path.join(directory, name), path.join(directory, normalized));
    }
  }
};

const svgPageNumber = (filename: string, basename: string): number => {
  // `basename.svg` is a single-page part; `basename-N.svg` is page N.
  const suffix = filename.slice(basename.length, -".svg".length);
  const page = Number.parseInt(suffix.replace(/^-/, ""), 10);
  return Number.isNaN(page) ? 1 : page;
};

const isSvgPageOf = (filename: string, basename: string): boolean =>
  filename.endsWith(".svg") &&
  (filename === `${basename}.svg` || filename.startsWith(`${basename}-`));

/**
 * Lists a part's generated files in reading order. Sorted numerically, because
 * a lexical sort puts page 10 before page 2.
 */
export const collectPartFiles = (
  files: string[],
  basename: string,
): Pick<MetajsonPart, "svg" | "midi"> => ({
  svg: files
    .filter((name) => isSvgPageOf(name, basename))
    .sort(
      (left, right) =>
        svgPageNumber(left, basename) - svgPageNumber(right, basename),
    ),
  midi: `${basename}.midi`,
});

const POCKET_STYLE_TAGS: ReadonlyArray<readonly [string, string]> = [
  ["showFooter", "0"],
  ["measureSpacing", "1.45"],
  ["staffUpperBorder", "1.5"],
  ["staffLowerBorder", "2.5"],
  ["minSystemDistance", "8.5"],
  ["minSystemSpread", "8.5"],
];

const isElementNode = (node: XmlNode): node is XmlElement =>
  node.nodeType === 1;

const directStyleChildren = (node: XmlNode, tagName: string): XmlElement[] => {
  const children: XmlElement[] = [];
  for (let i = 0; i < node.childNodes.length; i++) {
    const child = node.childNodes.item(i);
    if (child && isElementNode(child) && child.nodeName === tagName) {
      children.push(child);
    }
  }
  return children;
};

const upsertStyleTag = (
  styleNode: XmlElement,
  tagName: string,
  value: string,
): boolean => {
  const existing = directStyleChildren(styleNode, tagName);
  if (existing.length === 0) {
    const element = styleNode.ownerDocument!.createElement(tagName);
    element.appendChild(styleNode.ownerDocument!.createTextNode(value));
    styleNode.appendChild(element);
    return true;
  }
  let changed = false;
  for (const node of existing) {
    if ((node.textContent ?? "").trim() !== value) {
      while (node.firstChild) {
        node.removeChild(node.firstChild);
      }
      node.appendChild(styleNode.ownerDocument!.createTextNode(value));
      changed = true;
    }
  }
  return changed;
};

const applyPartStyleHooks = (
  msczPath: string,
  options: { pocketStyle?: boolean; minSpatium?: number },
): void => {
  if (!options.pocketStyle && options.minSpatium === undefined) {
    return;
  }
  if (
    options.minSpatium !== undefined &&
    (!Number.isFinite(options.minSpatium) || options.minSpatium <= 0)
  ) {
    throw new Error("minSpatium must be a positive finite number");
  }
  const zip = new AdmZip(msczPath);
  const score = readScoreXml(zip);
  const document = new DOMParser().parseFromString(score.xml, "application/xml");
  if (document.getElementsByTagName("parsererror").length > 0) {
    throw new Error("Invalid .mscx XML");
  }
  let changed = false;
  for (const styleNode of Array.from(document.getElementsByTagName("Style"))) {
    if (options.pocketStyle) {
      for (const [tag, value] of POCKET_STYLE_TAGS) {
        if (upsertStyleTag(styleNode, tag, value)) {
          changed = true;
        }
      }
    }
    if (options.minSpatium !== undefined) {
      const existingSpatium = directStyleChildren(styleNode, "spatium");
      const current = existingSpatium.length > 0
        ? Number.parseFloat((existingSpatium[0].textContent ?? "").trim())
        : Number.NaN;
      if (!Number.isFinite(current) || current < options.minSpatium) {
        if (upsertStyleTag(styleNode, "spatium", String(options.minSpatium))) {
          changed = true;
        }
      }
    }
  }
  if (changed) {
    const serialized = new XMLSerializer().serializeToString(document);
    zip.updateFile(score.name, Buffer.from(serialized, "utf8"));
    const temporaryPath = path.join(
      path.dirname(msczPath),
      `.${path.basename(msczPath)}.${process.pid}.${Date.now()}.style.tmp`,
    );
    try {
      zip.writeZip(temporaryPath);
      fs.copyFileSync(temporaryPath, msczPath);
    } finally {
      if (fs.existsSync(temporaryPath)) {
        fs.unlinkSync(temporaryPath);
      }
    }
  }
};

export const exportScoreFolder = (options: RunExportOptions): ExportResult => {
  if (options.selectedParts.length === 0) {
    throw new ExportError(
      "EXPORT_NO_PARTS",
      "Select at least one compatible part",
    );
  }
  assertSupportedMscz(options.msczPath);
  if (
    !fs.existsSync(options.destinationDirectory) ||
    !fs.statSync(options.destinationDirectory).isDirectory()
  ) {
    throw new ExportError(
      "EXPORT_DESTINATION_NOT_DIRECTORY",
      "Export destination is not a directory",
      { path: options.destinationDirectory },
    );
  }

  const stagingDirectory = fs.mkdtempSync(
    path.join(os.tmpdir(), "cadernin-export-"),
  );
  const copiedFiles: string[] = [];
  const title = safeFilename(options.title);
  const exportDirectory = path.join(options.destinationDirectory, title);
  let createdExportDirectory = false;
  try {
    if (fs.existsSync(exportDirectory) && !fs.statSync(exportDirectory).isDirectory()) {
      throw new ExportError(
        "EXPORT_DESTINATION_NOT_DIRECTORY",
        "Export destination is not a directory",
        { path: exportDirectory },
      );
    }
    const scorePath = path.join(stagingDirectory, `${title}.mscz`);
    copyMsczWithMeta(options.msczPath, scorePath, options.metadata);

    const split = splitScoreParts(options.mscorePath, scorePath);
    const selectedInScoreOrder = [...options.selectedParts].sort(
      (left, right) => left.scoreIndex - right.scoreIndex,
    );
    // Guard against the file changing between reading its metadata and
    // exporting. Names cannot be compared here: --score-meta reports an
    // instrument's long name ("Eufônio B♭ (concerto)") while --score-parts
    // reports the part name ("Bombardino"), and they differ for most parts.
    if (
      selectedInScoreOrder.some(
        (part) =>
          part.scoreIndex < 0 || part.scoreIndex >= split.parts.length,
      )
    ) {
      throw new ExportError(
        "EXPORT_SCORE_CHANGED",
        "Selected parts no longer match the score",
      );
    }

    const basenames = buildPartBasenames(
      title,
      selectedInScoreOrder,
    );
    const job: Array<{ in: string; out: string | string[] }> = [
      { in: scorePath, out: path.join(stagingDirectory, `${title}.midi`) },
    ];

    for (const part of selectedInScoreOrder) {
      const partPath = path.join(
        stagingDirectory,
        `part-${part.scoreIndex}.mscz`,
      );
      const partBuffer = Buffer.from(split.partsBin[part.scoreIndex], "base64");
      fs.writeFileSync(partPath, partBuffer);
      if (
        partBuffer.length > 0 &&
        (options.pocketStyle || options.minSpatium !== undefined)
      ) {
        applyPartStyleHooks(partPath, {
          pocketStyle: options.pocketStyle,
          minSpatium: options.minSpatium,
        });
      }
      const basename = basenames.get(part.id)!;
      job.push({
        in: partPath,
        out: [
          path.join(stagingDirectory, `${basename}.svg`),
          path.join(stagingDirectory, `${basename}.midi`),
        ],
      });
    }

    const jobPath = path.join(stagingDirectory, "job.json");
    fs.writeFileSync(jobPath, JSON.stringify(job));
    runConversionJob(options.mscorePath, jobPath);
    normalizeGeneratedFilenames(stagingDirectory);
    assertGeneratedAssets(
      stagingDirectory,
      title,
      selectedInScoreOrder.map((part) => basenames.get(part.id)!),
    );
    const generatedNames = fs.readdirSync(stagingDirectory);
    const source = readMsczIdentity(options.msczPath);
    const metajson: Metajson = {
      version: METAJSON_VERSION,
      ...(source ? { source } : {}),
      composer: options.metadata.composer,
      arranger: options.metadata.arranger,
      previousSource: options.metadata.previousSource,
      poet: options.metadata.poet,
      // The part name, as MuseScore titles the generated part — that is what
      // is printed on the musician's sheet. Carried verbatim; filenames are
      // only transport.
      parts: selectedInScoreOrder.map((part) => ({
        name: split.parts[part.scoreIndex],
        instrument: part.instrument,
        ...collectPartFiles(generatedNames, basenames.get(part.id)!),
      })),
    };
    fs.writeFileSync(
      path.join(stagingDirectory, `${title}.metajson`),
      JSON.stringify(metajson, null, 2),
    );

    const generatedFiles = fs
      .readdirSync(stagingDirectory)
      .filter((name) =>
        [".mscz", ".svg", ".midi", ".metajson"].includes(path.extname(name)),
      )
      .filter((name) => !name.startsWith("part-"))
      .sort();
    // Checked before copying anything: failing partway would leave the
    // destination holding half an export.
    const conflicts = generatedFiles.filter((name) =>
      fs.existsSync(path.join(exportDirectory, name)),
    );
    if (conflicts.length > 0 && !options.overwrite) {
      throw new ExportError(
        "EXPORT_DESTINATION_NOT_EMPTY",
        `Destination already has: ${conflicts.join(", ")}`,
        { files: conflicts, directory: exportDirectory },
      );
    }

    if (!fs.existsSync(exportDirectory)) {
      fs.mkdirSync(exportDirectory);
      createdExportDirectory = true;
    }
    for (const name of generatedFiles) {
      const destination = path.join(exportDirectory, name);
      const replacing = conflicts.includes(name);
      fs.copyFileSync(
        path.join(stagingDirectory, name),
        destination,
        replacing ? 0 : fs.constants.COPYFILE_EXCL,
      );
      // Only roll back files we created. Removing one we overwrote would
      // destroy the user's previous export instead of restoring it.
      if (!replacing) {
        copiedFiles.push(destination);
      }
    }

    return {
      directory: exportDirectory,
      files: generatedFiles,
    };
  } catch (error) {
    for (const file of copiedFiles) {
      fs.unlinkSync(file);
    }
    if (createdExportDirectory && fs.readdirSync(exportDirectory).length === 0) {
      fs.rmdirSync(exportDirectory);
    }
    throw error;
  } finally {
    fs.rmSync(stagingDirectory, { recursive: true, force: true });
  }
};
