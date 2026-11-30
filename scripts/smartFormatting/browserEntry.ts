// The browser half of the corpus harness (ticket 045), bundled by corpus.ts and run in headless
// Chrome: opens one score with the browser pipeline, as a reformat of a stored revision would
// (default profile, the parts the hand-formatted version has, fingerings where it had them), and
// returns each part's page geometry drawn with Verovio's bounding boxes. The rest of the analysis
// runs in Node on that geometry.
import { createScoreLibrary } from "../../src/lib/browserScore/index";
import type { Part } from "../../src/lib/browserScore/types";
import { pirataInstrument } from "../../src/lib/instruments";
import { profileWithChoices } from "../../src/lib/scoreRender/renderForUpload";
import { caderninhoPartTransform } from "../../src/lib/scoreRender/partTransform";
import { libraryOptionsFor, resolvePartFormatting, sheetLayoutFor } from "../../src/lib/scoreRender/profile";
import { pageGeometry, type PageGeometry } from "../../src/lib/smartFormatting/geometry";
import { choicesFrom, partRows } from "../../src/tsx/screens/upload/enviarState";
import { DEFAULT_FORMATTING_PROFILE, type FormattingProfile } from "../../types/formattingProfile";
import { partKeyOf, POSITION_ELEMENTS, type PositionCounts, type RenderedPart, type RenderedScore } from "./rendered";

export type RenderRequest = {
  bytes: number[];
  name: string;
  /** The parts of the hand-formatted version (normalized names) and whether each had fingerings. */
  handParts: { key: string; fingered: boolean }[];
  /** Drop MusicXML position attributes before rendering (to see whether the renderer uses them). */
  stripPositions?: boolean;
  profile?: FormattingProfile;
};

const POSITION_ATTRIBUTES = ["default-x", "default-y", "relative-x", "relative-y"];

/** Elements of a part's MusicXML that carry a position attribute, by element name. */
function positionCounts(document: Document): PositionCounts {
  const counts: PositionCounts = {};
  for (const name of POSITION_ELEMENTS) {
    const elements = Array.from(document.getElementsByTagName(name));
    counts[name] = {
      elements: elements.length,
      positioned: elements.filter((element) => POSITION_ATTRIBUTES.some((attribute) => element.hasAttribute(attribute))).length,
    };
  }
  return counts;
}

export async function renderScore(request: RenderRequest): Promise<RenderedScore> {
  const profile = request.profile ?? DEFAULT_FORMATTING_PROFILE;
  const library = await createScoreLibrary({
    adapter: "webmscore-1.2.1", execution: "worker", ...libraryOptionsFor(profile),
    assets: { manifestUrl: new URL("/browser-score/manifest.json", location.href), workerUrl: new URL("/browser-score/worker.js", location.href) },
  });
  let effective = profile;
  let choices: ReturnType<typeof choicesFrom> = [];
  const positions = new Map<string, PositionCounts>();
  try {
    const session = await library.open({ bytes: new Uint8Array(request.bytes), format: "mscz", name: request.name }, {
      compatibility: "allowUnverified",
      partTransform: (input) => {
        const document = new DOMParser().parseFromString(input.musicXml, "application/xml");
        positions.set(input.part.id, positionCounts(document));
        let musicXml = input.musicXml;
        if (request.stripPositions) {
          for (const name of POSITION_ELEMENTS) {
            for (const element of Array.from(document.getElementsByTagName(name))) {
              for (const attribute of POSITION_ATTRIBUTES) {element.removeAttribute(attribute);}
            }
          }
          musicXml = new XMLSerializer().serializeToString(document);
        }
        return caderninhoPartTransform(effective, undefined,
          (part) => choices.find((choice) => choice.ordinal === part.ordinal)?.instrument)({ ...input, musicXml });
      },
      partLayout: (part) => ({ ...sheetLayoutFor(resolvePartFormatting(effective, part)), boundingBoxes: true }),
    });
    try {
      const catalog = await session.prepareParts({ policy: "preserveExistingOrGenerateIfNone", expectedRevision: 0 });
      const rows = partRows(catalog.parts).map((row) => {
        const hand = request.handParts.find((part) => part.key === partKeyOf(row.name));
        const fingerings = row.fingeringsAvailable && !!hand?.fingered;
        return { ...row, include: !!hand && row.instrument !== null, fingerings,
          instrument: row.instrument ? pirataInstrument(row.instrument, fingerings) : null };
      });
      choices = choicesFrom(rows);
      effective = profileWithChoices(profile, catalog.parts, choices);
      const parts: RenderedPart[] = [];
      for (const choice of choices) {
        const part = catalog.parts.find((candidate) => candidate.ordinal === choice.ordinal) as Part;
        const view = { kind: "part" as const, partId: part.id };
        const started = performance.now();
        const { pageCount } = await session.getPages(view);
        const pages: { geometry: PageGeometry; texts: Record<string, string>; digitMm: Record<string, number>; measures: number }[] = [];
        let layout = null, warnings: string[] = [];
        for (let number = 1; number <= pageCount; number++) {
          const page = await session.renderPage(view, number, { expectedRevision: catalog.revision });
          layout = page.layout ?? null;
          warnings = [...new Set([...warnings, ...page.warnings.map((warning) => warning.code)])];
          if (!page.boxes) {throw new Error("The page has no bounding boxes");}
          const document = new DOMParser().parseFromString(page.boxes.svg, "image/svg+xml");
          const geometry = pageGeometry(document, page.boxes.fingerings);
          const scale = new Map(page.boxes.fingerings.map((placement) => [placement.id, placement.scale]));
          const texts: Record<string, string> = {};
          const digitMm: Record<string, number> = {};
          const definition = Array.from(document.getElementsByTagName("svg")).find((svg) => (svg.getAttribute("class") ?? "").includes("definition-scale"));
          const unitsWide = Number(definition?.getAttribute("viewBox")?.trim().split(/[\s,]+/)[2]);
          const mm = geometry.area.widthMm / unitsWide;
          for (const system of geometry.systems) {
            for (const box of system.elements) {
              if (!box.movable || !box.id) {continue;}
              const element = document.getElementById(box.id);
              if (!element) {continue;}
              texts[box.id] = Array.from(element.getElementsByTagName("tspan"))
                .filter((tspan) => !tspan.getElementsByTagName("tspan").length)
                .map((tspan) => tspan.textContent ?? "").join("").replace(/\s+/g, " ").trim();
              if (box.class === "fing") {
                const sizes = Array.from(element.getElementsByTagName("tspan")).map((tspan) => parseFloat(tspan.getAttribute("font-size") ?? "")).filter((size) => size > 0);
                // Liberation Serif digits are 0.66 em tall.
                if (sizes.length) {digitMm[box.id] = Math.round(Math.max(...sizes) * mm * (scale.get(box.id) ?? 1) * 0.66 * 1000) / 1000;}
              }
            }
          }
          const measures = Array.from(document.getElementsByTagName("g")).filter((g) => (g.getAttribute("class") ?? "").trim() === "measure").length;
          pages.push({ geometry, texts, digitMm, measures });
        }
        parts.push({
          ordinal: part.ordinal, name: part.name, key: partKeyOf(part.name), instrument: choice.instrument,
          fingered: !!choice.fingerings, pages, layout, warnings, positions: positions.get(part.id) ?? {},
          ms: Math.round(performance.now() - started),
        });
      }
      return { parts };
    } finally {
      await session.dispose();
    }
  } finally {
    await library.dispose();
  }
}
