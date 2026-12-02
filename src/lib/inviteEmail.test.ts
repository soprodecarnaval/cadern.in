import { describe, expect, it } from "vitest";
import { normalizeInviteEmail } from "./inviteEmail";

describe("normalizeInviteEmail", () => {
  it("trims and lowercases", () => {
    expect(normalizeInviteEmail("  Ana.Souza@Example.COM ")).toBe(
      "ana.souza@example.com",
    );
  });

  it("leaves a normalized email unchanged", () => {
    expect(normalizeInviteEmail("ana@x.com")).toBe("ana@x.com");
  });
});
