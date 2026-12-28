import fs from "node:fs";
import path from "node:path";
import AdmZip from "adm-zip";
import { DOMParser, XMLSerializer } from "@xmldom/xmldom";
import type {
  Document as XmlDocument,
  Element as XmlElement,
  Node as XmlNode,
} from "@xmldom/xmldom";
import { readScoreXml } from "./msczArchive";

const OFFSET_TARGET_TAGS = [
  "RehearsalMark",
  "Tempo",
  "Volta",
  "Dynamic",
] as const;
const MAX_OFFSET_SP = 2.0;

const STYLE_DEFAULTS: ReadonlyArray<readonly [string, string]> = [
  ["measureNumberInterval", "1"],
  ["showMeasureNumber", "1"],
  ["enableIndentationOnFirstSystem", "0"],
];

export interface SanitizeXmlResult {
  xml: string;
  removedTBoxes: number;
  cleanedOffsets: number;
  cleanedMinDistance: number;
  styleUpdated: number;
  changed: boolean;
}

const isElementNode = (node: XmlNode): node is XmlElement =>
  node.nodeType === 1;

const directChildren = (node: XmlNode, tagName: string): XmlElement[] => {
  const children: XmlElement[] = [];
  for (let i = 0; i < node.childNodes.length; i++) {
    const child = node.childNodes.item(i);
    if (child && isElementNode(child) && child.nodeName === tagName) {
      children.push(child);
    }
  }
  return children;
};

const replaceText = (node: XmlNode, value: string): void => {
  while (node.firstChild) {
    node.removeChild(node.firstChild);
  }
  node.appendChild(node.ownerDocument!.createTextNode(value));
};

const removeOrphanTBoxes = (score: XmlElement): number => {
  let removed = 0;
  for (const tbox of directChildren(score, "TBox")) {
    score.removeChild(tbox);
    removed++;
  }
  for (const staff of Array.from(score.getElementsByTagName("Staff"))) {
    for (const tbox of Array.from(staff.getElementsByTagName("TBox"))) {
      if (tbox.parentNode) {
        tbox.parentNode.removeChild(tbox);
        removed++;
      }
    }
  }
  return removed;
};

const cleanAnnotationGeometry = (
  document: XmlDocument,
): { cleanedOffsets: number; cleanedMinDistance: number } => {
  let cleanedOffsets = 0;
  let cleanedMinDistance = 0;

  for (const tagName of OFFSET_TARGET_TAGS) {
    for (const element of Array.from(document.getElementsByTagName(tagName))) {
      for (const offset of directChildren(element, "offset")) {
        const x = Number.parseFloat(offset.getAttribute("x") ?? "0");
        const y = Number.parseFloat(offset.getAttribute("y") ?? "0");
        if (
          (Number.isFinite(x) && Math.abs(x) > MAX_OFFSET_SP) ||
          (Number.isFinite(y) && Math.abs(y) > MAX_OFFSET_SP)
        ) {
          element.removeChild(offset);
          cleanedOffsets++;
        }
      }
      for (const minDistance of directChildren(element, "minDistance")) {
        const value = Number.parseFloat((minDistance.textContent ?? "0").trim());
        if (Number.isFinite(value) && value < 0) {
          element.removeChild(minDistance);
          cleanedMinDistance++;
        }
      }
    }
  }

  return { cleanedOffsets, cleanedMinDistance };
};

const enforceStyleDefaults = (document: XmlDocument): number => {
  let styleUpdated = 0;
  for (const styleNode of Array.from(document.getElementsByTagName("Style"))) {
    for (const [key, desired] of STYLE_DEFAULTS) {
      const existing = directChildren(styleNode, key);
      if (existing.length === 0) {
        const element = document.createElement(key);
        element.appendChild(document.createTextNode(desired));
        styleNode.appendChild(element);
        styleUpdated++;
      } else {
        for (const node of existing) {
          const current = (node.textContent ?? "").trim();
          if (current !== desired) {
            replaceText(node, desired);
            styleUpdated++;
          }
        }
      }
    }
  }
  return styleUpdated;
};

/**
 * Sanitizes a single part `.mscx` XML string before MuseScore headless export:
 * removes orphan `<TBox>` frames, strips extreme manual `<offset>` and negative
 * `<minDistance>` on markings, and enforces clean `<Style>` defaults.
 */
export const sanitizePartMscxXml = (xml: string): SanitizeXmlResult => {
  const document = new DOMParser().parseFromString(xml, "application/xml");
  const parserErrors = document.getElementsByTagName("parsererror");
  if (parserErrors.length > 0) {
    throw new Error("Invalid .mscx XML");
  }
  const score = document.getElementsByTagName("Score").item(0);
  if (!score) {
    throw new Error("No Score element found in .mscx");
  }

  const removedTBoxes = removeOrphanTBoxes(score);
  const { cleanedOffsets, cleanedMinDistance } =
    cleanAnnotationGeometry(document);
  const styleUpdated = enforceStyleDefaults(document);
  const changed =
    removedTBoxes + cleanedOffsets + cleanedMinDistance + styleUpdated > 0;

  return {
    xml: new XMLSerializer().serializeToString(document),
    removedTBoxes,
    cleanedOffsets,
    cleanedMinDistance,
    styleUpdated,
    changed,
  };
};

/**
 * Sanitizes the root `.mscx` inside a staged part `.mscz` archive in place.
 */
export const sanitizePartMsczFile = (msczPath: string): SanitizeXmlResult => {
  const zip = new AdmZip(msczPath);
  const score = readScoreXml(zip);
  const result = sanitizePartMscxXml(score.xml);

  if (result.changed) {
    zip.updateFile(score.name, Buffer.from(result.xml, "utf8"));
    const temporaryPath = path.join(
      path.dirname(msczPath),
      `.${path.basename(msczPath)}.${process.pid}.${Date.now()}.tmp`,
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

  return result;
};
