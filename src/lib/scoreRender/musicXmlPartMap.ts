// Which full-score MusicXML parts each uploaded cadern.in part is drawn from, kept in the
// revision's .musicxml so a reformat can start from it: the engine generates one part per
// MusicXML part, with the MusicXML's names, and the map gives them back their stored name and
// ordinal. Written as MusicXML's own extension point,
// <identification><miscellaneous><miscellaneous-field name="cadernin-part">{json}</…>.
import { z } from "zod";

export const PART_MAP_FIELD = "cadernin-part";

const zPartMapEntry = z.object({
  ordinal: z.number().int().positive(),
  name: z.string().min(1),
  musicXmlParts: z.array(z.string().min(1)),
});
export type PartMapEntry = z.infer<typeof zPartMapEntry>;

/** The part map a MusicXML file carries, and its score parts (id and part name) in part-list order. */
export type PartMap = { scoreParts: readonly { id: string; name: string }[]; parts: readonly PartMapEntry[] };

type Codec = { parse: (text: string) => Document; serialize: (document: Document) => string };
const domCodec: Codec = {
  parse: (text) => new DOMParser().parseFromString(text, "application/xml"),
  serialize: (document) => new XMLSerializer().serializeToString(document),
};

const childElements = (parent: Element, name?: string): Element[] =>
  Array.from(parent.childNodes).filter((node): node is Element => node.nodeType === 1 && (!name || (node as Element).localName === name));
function ensureChild(parent: Element, name: string, before: readonly string[]): Element {
  const existing = childElements(parent, name)[0];
  if (existing) {return existing;}
  const created = parent.ownerDocument.createElement(name);
  parent.insertBefore(created, childElements(parent).find((element) => before.includes(element.localName)) ?? null);
  return created;
}
const partMapFields = (root: Element) => childElements(root, "identification")
  .flatMap((identification) => childElements(identification, "miscellaneous"))
  .flatMap((miscellaneous) => childElements(miscellaneous, "miscellaneous-field"))
  .filter((field) => field.getAttribute("name") === PART_MAP_FIELD);

/** `musicXml` with the part map, replacing any it had. */
export function withPartMap(musicXml: string, parts: readonly PartMapEntry[], codec: Codec = domCodec): string {
  const document = codec.parse(musicXml);
  const root = document.documentElement;
  if (root?.localName !== "score-partwise") {return musicXml;}
  for (const field of partMapFields(root)) {field.parentNode?.removeChild(field);}
  // <identification> comes before <defaults>, <credit> and <part-list>; <miscellaneous> is its last child.
  const identification = ensureChild(root, "identification", ["defaults", "credit", "part-list"]);
  const miscellaneous = ensureChild(identification, "miscellaneous", []);
  for (const part of parts) {
    const field = document.createElement("miscellaneous-field");
    field.setAttribute("name", PART_MAP_FIELD);
    field.appendChild(document.createTextNode(JSON.stringify(part)));
    miscellaneous.appendChild(field);
  }
  return codec.serialize(document);
}

/**
 * The part map of `musicXml`, or null when it has none or it is not usable: every entry must
 * name one score part of the file, no part twice, with distinct ordinals and names.
 */
export function readPartMap(musicXml: string, codec: Codec = domCodec): PartMap | null {
  let document: Document;
  try { document = codec.parse(musicXml); } catch { return null; }
  const root = document.documentElement;
  if (root?.localName !== "score-partwise" || document.getElementsByTagName("parsererror").length) {return null;}
  const scoreParts = childElements(root, "part-list").flatMap((list) => childElements(list, "score-part"))
    .map((part) => ({ id: part.getAttribute("id") ?? "", name: childElements(part, "part-name")[0]?.textContent?.trim() ?? "" }));
  const partIds = scoreParts.map((part) => part.id);
  const parts: PartMapEntry[] = [];
  for (const field of partMapFields(root)) {
    let value: unknown;
    try { value = JSON.parse(field.textContent ?? ""); } catch { return null; }
    const entry = zPartMapEntry.safeParse(value);
    if (!entry.success) {return null;}
    parts.push(entry.data);
  }
  const used = parts.map((part) => part.musicXmlParts[0]);
  const usable = parts.length > 0 &&
    parts.every((part) => part.musicXmlParts.length === 1 && partIds.includes(part.musicXmlParts[0])) &&
    new Set(used).size === parts.length &&
    new Set(parts.map((part) => part.ordinal)).size === parts.length &&
    new Set(parts.map((part) => part.name)).size === parts.length;
  return usable ? { scoreParts, parts } : null;
}
