import { describe, expect, it } from "vitest";
import {
  TROMBONE_ALTERNATIVES,
  TROMBONE_POSITIONS,
  newTrombonePicker,
} from "./fingerings";

describe("trombone slide positions", () => {
  it("maps C-indexed keys 42, 69, 71, and 72 to their primary slide positions", () => {
    expect(TROMBONE_POSITIONS[42]).toBe(7); // concert E2
    expect(TROMBONE_POSITIONS[69]).toBe(4); // concert G4
    expect(TROMBONE_POSITIONS[71]).toBe(2); // concert A4
    expect(TROMBONE_POSITIONS[72]).toBe(1); // concert Bb4
  });

  it("includes alternatives for C-indexed keys 42, 69, 71, and 72", () => {
    expect(TROMBONE_ALTERNATIVES[42]).toEqual([7]);
    expect(TROMBONE_ALTERNATIVES[69]).toEqual([4, 6]);
    expect(TROMBONE_ALTERNATIVES[71]).toEqual([2, 4, 6]);
    expect(TROMBONE_ALTERNATIVES[72]).toEqual([1, 3, 5]);
  });

  it("preserves existing valid trombone slide positions", () => {
    expect(TROMBONE_POSITIONS[43]).toBe(6); // concert F2
    expect(TROMBONE_POSITIONS[48]).toBe(1); // concert Bb2
    expect(TROMBONE_POSITIONS[55]).toBe(1); // concert F3
    expect(TROMBONE_POSITIONS[60]).toBe(1); // concert Bb3
    expect(TROMBONE_POSITIONS[67]).toBe(1); // concert F4
    expect(TROMBONE_POSITIONS[70]).toBe(3); // concert Ab4
  });

  it("picks position 7 for concert E2 (key 42) in dynamic trombone picker", () => {
    const pick = newTrombonePicker();
    expect(pick(42)).toBe("7");
  });
});
