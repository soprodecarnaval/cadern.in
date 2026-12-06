import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import AdmZip from "adm-zip";
import { describe, expect, it } from "vitest";
import { readScoreXml } from "./msczArchive";
import {
  sanitizePartMscxXml,
  sanitizePartMsczFile,
} from "./sanitizeMscz";

const buildMscz = (mscxXml: string, entryName = "part.mscx"): string => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "sanitize-mscz-test-"));
  const msczPath = path.join(directory, "part.mscz");
  const zip = new AdmZip();
  zip.addFile(
    "META-INF/container.xml",
    Buffer.from(
      `<?xml version="1.0" encoding="UTF-8"?><container><rootfiles><rootfile full-path="${entryName}"/></rootfiles></container>`,
      "utf8",
    ),
  );
  zip.addFile(entryName, Buffer.from(mscxXml, "utf8"));
  zip.writeZip(msczPath);
  return msczPath;
};

describe("sanitizePartMscxXml", () => {
  it("strips orphan TBox frames under Score and Staff while preserving VBox and HBox", () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<museScore version="4.20">
  <Score>
    <Style>
      <measureNumberInterval>1</measureNumberInterval>
      <showMeasureNumber>1</showMeasureNumber>
      <enableIndentationOnFirstSystem>0</enableIndentationOnFirstSystem>
    </Style>
    <TBox><Text><text>Orphan Score TBox</text></Text></TBox>
    <Staff id="1">
      <VBox><Text><style>title</style><text>Title</text></Text></VBox>
      <HBox><Text><text>Header</text></Text></HBox>
      <TBox><Text><text>Trailing Staff TBox</text></Text></TBox>
      <Measure><TBox><Text><text>Nested TBox</text></Text></TBox></Measure>
    </Staff>
  </Score>
</museScore>`;

    const result = sanitizePartMscxXml(xml);
    expect(result.removedTBoxes).toBe(3);
    expect(result.changed).toBe(true);
    expect(result.xml).not.toContain("<TBox>");
    expect(result.xml).not.toContain("Orphan Score TBox");
    expect(result.xml).not.toContain("Trailing Staff TBox");
    expect(result.xml).toContain("<VBox>");
    expect(result.xml).toContain("<HBox>");
  });

  it("strips extreme offsets and negative minDistance on target markings while keeping valid values", () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<museScore version="4.20">
  <Score>
    <Style>
      <measureNumberInterval>1</measureNumberInterval>
      <showMeasureNumber>1</showMeasureNumber>
      <enableIndentationOnFirstSystem>0</enableIndentationOnFirstSystem>
    </Style>
    <Staff id="1">
      <Measure>
        <voice>
          <RehearsalMark>
            <offset x="3.5" y="0.2"/>
            <minDistance>-1.2</minDistance>
            <text>A</text>
          </RehearsalMark>
          <Tempo>
            <offset x="-0.5" y="-2.1"/>
            <minDistance>0.5</minDistance>
          </Tempo>
          <Volta>
            <offset x="2.0" y="-2.0"/>
            <minDistance>0</minDistance>
          </Volta>
          <Dynamic>
            <offset x="0" y="2.5"/>
            <minDistance>-0.1</minDistance>
          </Dynamic>
          <Rest>
            <offset x="0" y="5.0"/>
          </Rest>
        </voice>
      </Measure>
    </Staff>
  </Score>
</museScore>`;

    const result = sanitizePartMscxXml(xml);
    expect(result.cleanedOffsets).toBe(3);
    expect(result.cleanedMinDistance).toBe(2);
    expect(result.changed).toBe(true);
    expect(result.xml).not.toContain('x="3.5"');
    expect(result.xml).not.toContain('y="-2.1"');
    expect(result.xml).not.toContain('y="2.5"');
    expect(result.xml).not.toContain("<minDistance>-1.2</minDistance>");
    expect(result.xml).not.toContain("<minDistance>-0.1</minDistance>");
    expect(result.xml).toContain('x="2.0" y="-2.0"');
    expect(result.xml).toContain("<minDistance>0.5</minDistance>");
    expect(result.xml).toContain("<minDistance>0</minDistance>");
    expect(result.xml).toContain('x="0" y="5.0"');
  });

  it("enforces Style defaults and reports changed=false when already clean", () => {
    const dirtyXml = `<?xml version="1.0" encoding="UTF-8"?>
<museScore version="4.20">
  <Score>
    <Style>
      <showMeasureNumber>0</showMeasureNumber>
      <enableIndentationOnFirstSystem>1</enableIndentationOnFirstSystem>
    </Style>
    <Staff id="1"/>
  </Score>
</museScore>`;

    const first = sanitizePartMscxXml(dirtyXml);
    expect(first.styleUpdated).toBe(3);
    expect(first.changed).toBe(true);
    expect(first.xml).toContain("<measureNumberInterval>1</measureNumberInterval>");
    expect(first.xml).toContain("<showMeasureNumber>1</showMeasureNumber>");
    expect(first.xml).toContain(
      "<enableIndentationOnFirstSystem>0</enableIndentationOnFirstSystem>",
    );

    const second = sanitizePartMscxXml(first.xml);
    expect(second.changed).toBe(false);
    expect(second.removedTBoxes).toBe(0);
    expect(second.cleanedOffsets).toBe(0);
    expect(second.cleanedMinDistance).toBe(0);
    expect(second.styleUpdated).toBe(0);
  });

  it("throws on malformed XML or missing Score element", () => {
    expect(() => sanitizePartMscxXml("<museScore><broken></museScore>")).toThrow();
    expect(() => sanitizePartMscxXml("<museScore><Other/></museScore>")).toThrow(
      /No Score element/,
    );
  });
});

describe("sanitizePartMsczFile", () => {
  it("sanitizes the root .mscx entry inside a .mscz archive in place", () => {
    const msczPath = buildMscz(`<?xml version="1.0" encoding="UTF-8"?>
<museScore version="4.20">
  <Score>
    <Style>
      <showMeasureNumber>0</showMeasureNumber>
    </Style>
    <Staff id="1">
      <TBox><Text><text>Remove me</text></Text></TBox>
      <Measure><voice><Dynamic><offset x="4.0" y="0"/></Dynamic></voice></Measure>
    </Staff>
  </Score>
</museScore>`);

    try {
      const first = sanitizePartMsczFile(msczPath);
      expect(first.removedTBoxes).toBe(1);
      expect(first.cleanedOffsets).toBe(1);
      expect(first.styleUpdated).toBe(3);
      expect(first.changed).toBe(true);

      const { xml } = readScoreXml(new AdmZip(msczPath));
      expect(xml).not.toContain("<TBox>");
      expect(xml).not.toContain('x="4.0"');
      expect(xml).toContain("<measureNumberInterval>1</measureNumberInterval>");

      const second = sanitizePartMsczFile(msczPath);
      expect(second.changed).toBe(false);
    } finally {
      fs.rmSync(path.dirname(msczPath), { recursive: true, force: true });
    }
  });
});
