import { describe, expect, it } from "vitest";
import { overrideCounts, readMscx } from "./mscx";

const part = (name: string, measures: string) => `
  <Score>
    <Style><createMultiMeasureRests>1</createMultiMeasureRests></Style>
    <metaTag name="partName">${name}</metaTag>
    <Part><Staff id="1"/></Part>
    <Staff id="1">${measures}</Staff>
    <name>${name}</name>
  </Score>`;

const file = `<?xml version="1.0" encoding="UTF-8"?>
<museScore version="3.02">
<programVersion>3.6.2</programVersion>
<Score>
  <Staff id="1"><Measure><voice><Rest><durationType>measure</durationType></Rest></voice></Measure></Staff>
  ${part("BONE PIRATA", `
    <Measure>
      <voice>
        <RehearsalMark><offset x="-3.4" y="-3.7"/><text>A</text></RehearsalMark>
        <Tempo><tempo>2.5</tempo><text><sym>metNoteQuarterUp</sym> = 150</text></Tempo>
        <Chord><durationType>half</durationType>
          <Note><Fingering><offset x="0" y="-1.43"/><text>12</text></Fingering><pitch>67</pitch></Note>
        </Chord>
        <StaffText><offset x="0" y="-4.8"/><text>0</text></StaffText>
        <StaffText><visible>0</visible><text>hidden</text></StaffText>
      </voice>
    </Measure>
    <Measure>
      <Jump><text>D.C.</text><jumpTo>start</jumpTo></Jump>
      <voice>
        <Spanner type="Volta"><Volta><beginText>1.</beginText><endings>1</endings><Segment><offset x="1" y="0"/></Segment></Volta><next><location><measures>1</measures></location></next></Spanner>
        <StaffText><autoplace>0</autoplace><placement>below</placement><text><b>Solo</b> forte</text></StaffText>
        <SystemText><text>D.S. al Coda</text></SystemText>
        <Chord><Note><Fingering><offset x="0.5" y="-2"/><text>3</text></Fingering></Note></Chord>
      </voice>
    </Measure>
    <Measure>
      <voice><Spanner type="Volta"><prev><location><measures>-1</measures></location></prev></Spanner><Rest/></voice>
    </Measure>`)}
</Score>
</museScore>`;

describe("readMscx", () => {
  const [bone] = readMscx(file);

  it("reads each excerpt as a part, with its measures", () => {
    expect(readMscx(file)).toHaveLength(1);
    expect(bone.name).toBe("BONE PIRATA");
    expect(bone.measures).toBe(3);
  });

  it("reads the markings in order with their class, measure, text and overrides", () => {
    expect(bone.markings.map((found) => [found.class, found.element, found.measure, found.text])).toEqual([
      ["rehearsal", "RehearsalMark", 0, "A"],
      ["tempo", "Tempo", 0, "<metNoteQuarterUp> = 150"],
      ["fingering", "Fingering", 0, "12"],
      // A staff text holding only digits is a pirata written by an older plugin version.
      ["fingering", "StaffText", 0, "0"],
      ["jump", "Jump", 1, "D.C."],
      ["volta", "Volta", 1, "1."],
      ["staffText", "StaffText", 1, "Solo forte"],
      ["jump", "SystemText", 1, "D.S. al Coda"],
      ["fingering", "Fingering", 1, "3"],
    ]);
    expect(bone.markings[0].offset).toEqual({ x: -3.4, y: -3.7 });
    expect(bone.markings[5].offset).toEqual({ x: 1, y: 0 });
    expect(bone.markings[6]).toMatchObject({ autoplaceOff: true, placement: "below", offset: null });
  });

  it("counts the overrides per class", () => {
    const counts = overrideCounts(bone.markings);
    expect(counts.fingering).toEqual({ elements: 3, offset: 3, offsetX: 1, autoplaceOff: 0, placement: 0 });
    expect(counts.staffText).toEqual({ elements: 1, offset: 0, offsetX: 0, autoplaceOff: 1, placement: 1 });
    expect(counts.rehearsal).toEqual({ elements: 1, offset: 1, offsetX: 1, autoplaceOff: 0, placement: 0 });
    expect(counts.volta.offsetX).toBe(1);
  });

  it("reads a score without excerpts as one part", () => {
    const plain = file.replace(/\n {2}<Score>[\s\S]*<\/Score>\n<\/Score>/, "\n</Score>");
    expect(readMscx(plain)).toEqual([{ name: "", measures: 1, markings: [] }]);
    expect(() => readMscx("<museScore/>")).toThrow();
  });
});
