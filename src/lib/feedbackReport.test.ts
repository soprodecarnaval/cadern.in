import { describe, expect, it } from "vitest";
import { feedbackDetails, feedbackMailto, MAX_MAILTO_LENGTH } from "./feedbackReport";

const at = new Date(2026, 10, 30, 14, 5, 9);
const context = {
  page: "https://cadern.in/bloco/carnaval/gerenciar?detalhes",
  errors: [{ at, message: "TypeError: boom" }],
  userAgent: "Firefox",
};
const decode = (url: string) => {
  const query = new URLSearchParams(url.slice(url.indexOf("?") + 1));
  return { to: url.slice("mailto:".length, url.indexOf("?")), subject: query.get("subject"), body: query.get("body") };
};

describe("feedbackMailto", () => {
  it("addresses the report with its kind, message, reply email and details", () => {
    const { to, subject, body } = decode(feedbackMailto({
      to: "contato@exemplo.org", kind: "erro", message: "  O PDF não baixa. ", email: " eu@exemplo.org ", context,
    }));
    expect(to).toBe("contato@exemplo.org");
    expect(subject).toBe("cadern.in · Erro");
    expect(body).toBe([
      "O PDF não baixa.",
      "",
      "Email para resposta: eu@exemplo.org",
      "",
      "— Detalhes técnicos —",
      "Página: https://cadern.in/bloco/carnaval/gerenciar?detalhes",
      "Navegador: Firefox",
      "Erros recentes (1):",
      "- 14:05:09 TypeError: boom",
    ].join("\n"));
  });

  it("leaves out the reply email and the details when not given", () => {
    const { subject, body } = decode(feedbackMailto({ to: "a@b.c", kind: "elogio", message: "Adorei!", email: "", context: null }));
    expect(subject).toBe("cadern.in · Elogio");
    expect(body).toBe("Adorei!");
  });

  it("says when there were no errors", () => {
    expect(feedbackDetails({ ...context, errors: [] })).toContain("Erros recentes: nenhum");
  });

  it("drops the oldest errors to keep the link short, but never the message", () => {
    const errors = Array.from({ length: 20 }, (_, i) => ({ at, message: `Erro ${i} ${"x".repeat(200)}` }));
    const url = feedbackMailto({ to: "a@b.c", kind: "erro", message: "Travou", email: "", context: { ...context, errors } });
    expect(url.length).toBeLessThanOrEqual(MAX_MAILTO_LENGTH);
    const { body } = decode(url);
    expect(body).toContain("Erro 19 ");
    expect(body).not.toContain("Erro 0 ");
    expect(body).toMatch(/Erros recentes \(\d+; mais \d+ antigos fora deste email\)/);

    const long = "a".repeat(3000);
    expect(decode(feedbackMailto({ to: "a@b.c", kind: "sugestao", message: long, email: "", context })).body).toContain(long);
  });
});
