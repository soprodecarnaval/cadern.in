import { describe, expect, it } from "vitest";
import type { Instrument } from "../../../types/instrument";
import { pageFingerings, positionLegend } from "./positionLegend";

const key = (svg: string, part: Instrument, player?: Instrument) =>
  positionLegend(svg, part, player).map(({ position, valves }) => `${position}(${valves})`);

const page = (...texts: string[]) => `<svg>${texts.map((text, i) =>
  `<g id="f${i}" class="fing" data-startid="#n${i}"><text x="1" y="2"><tspan class="text">\n<tspan font-size="290px">${text}</tspan></tspan></text></g>`).join("")}` +
  `<g class="tempo"><text>120</text></g></svg>`;
const THREE_VALVES = ["1(0)", "2(2)", "3(1)", "4(12)", "5(23)", "6(13)", "7(123)"];

describe("positionLegend", () => {
  it("reads only the fingerings of a page", () => {
    expect(pageFingerings(page("1", "4"))).toEqual(["1", "4"]);
  });

  it.each(["trompete", "trompete pirata", "bombardino", "tuba", "tuba eb"] as const)("gives %s the valves of every position", (instrument) => {
    expect(key(page("1", "2", "4"), instrument)).toEqual(THREE_VALVES);
  });

  it("continues with the 4th valve up to the lowest tuba position on the page", () => {
    expect(key(page("1", "9"), "tuba")).toEqual([...THREE_VALVES, "8(14)", "9(124)"]);
    expect(key(page("12", "3"), "tuba").slice(-3)).toEqual(["10(234)", "11(134)", "12(1234)"]);
  });

  it("leaves out pages numbered by valves", () => {
    expect(key(page("0", "2", "12"), "trompete")).toEqual([]);
    expect(key(page("13", "23", "123", "1"), "trompete")).toEqual([]);
  });

  it("leaves out pages whose numbers could be either notation", () => {
    expect(key(page("1", "2", "12"), "trompete")).toEqual([]);
  });

  it("leaves out numbers the arranger wrote in another way", () => {
    expect(key(page("3", "1-2"), "trompete")).toEqual([]);
  });

  it.each(["bombardino", "tuba"] as const)("gives %s the valves when it reads a trombone part", (player) => {
    expect(key(page("1", "4"), "trombone pirata", player)).toEqual(THREE_VALVES);
  });

  it("leaves out an Eb tuba reading a trombone part, whose positions are for Bb", () => {
    expect(key(page("1", "4"), "trombone pirata", "tuba eb")).toEqual([]);
  });

  it("leaves out slide and woodwind parts, and pages without fingerings", () => {
    expect(key(page("1", "4"), "trombone pirata")).toEqual([]);
    expect(key(page("1", "4"), "sax alto")).toEqual([]);
    expect(key("<svg/>", "trompete")).toEqual([]);
  });
});
