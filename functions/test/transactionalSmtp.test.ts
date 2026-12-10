import { describe, expect, it } from "vitest";
import { unlinkText } from "../src/transactionalSmtp";

describe("unlinkText", () => {
  it("breaks emails and names that look like addresses", () => {
    expect(unlinkText("ana.maria@example.com.br"))
      .toBe("ana‌.maria@‌example‌.com‌.br");
    expect(unlinkText("Bloco do cadern.in")).toBe("Bloco do cadern‌.in");
  });

  it("leaves sentence ends and plain text alone", () => {
    expect(unlinkText("Olá, Ana! Tudo bem. Até já...")).toBe(
      "Olá, Ana! Tudo bem. Até já...",
    );
  });

  it("reads the same once the invisible marks are removed", () => {
    const text = "Convite de lia@bloco.org para Samba.BH";
    expect(unlinkText(text).replace(/‌/g, "")).toBe(text);
  });
});
