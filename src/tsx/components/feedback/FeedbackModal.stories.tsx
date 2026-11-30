import type { Meta, StoryObj } from "@storybook/react";
import { expect, fn, screen, userEvent, waitFor, within } from "@storybook/test";
import { FeedbackModalView } from "./FeedbackModalView";

const at = new Date(2026, 10, 30, 14, 5, 9);
const meta = {
  title: "Components/FeedbackModal",
  component: FeedbackModalView,
  args: {
    show: true,
    to: "contato@exemplo.org",
    defaultEmail: "",
    context: {
      page: "https://cadern.in/bloco-exemplo/carnaval/gerenciar?detalhes",
      errors: [
        { at, message: "FirebaseError: Missing or insufficient permissions." },
        { at, message: "Promessa rejeitada: TypeError: Failed to fetch" },
      ],
      userAgent: "Mozilla/5.0 (X11; Linux x86_64) Firefox/135.0",
    },
    onSend: fn(),
    onHide: fn(),
  },
} satisfies Meta<typeof FeedbackModalView>;
export default meta;
type Story = StoryObj<typeof FeedbackModalView>;

async function dialog() {
  const element = await screen.findByRole("dialog", { name: "Reportar erro, sugestão ou elogio" });
  await waitFor(() => expect(element).toBeVisible());
  return within(element);
}
const body = (mailto: string) => new URLSearchParams(mailto.slice(mailto.indexOf("?") + 1));

export const WithErrors: Story = {
  play: async () => {
    const modal = await dialog();
    await expect(modal.getByRole("radio", { name: "Erro" })).toBeChecked();
    // What goes along is shown before sending.
    const details = modal.getByLabelText("Detalhes técnicos");
    await expect(details).toHaveTextContent("Página: https://cadern.in/bloco-exemplo/carnaval/gerenciar?detalhes");
    await expect(details).toHaveTextContent("Erros recentes (2)");
    await expect(modal.getByRole("button", { name: "Abrir no email" })).toBeDisabled();
  },
};

export const SendSuggestion: Story = {
  play: async ({ args }) => {
    const modal = await dialog();
    await userEvent.click(modal.getByRole("radio", { name: "Sugestão" }));
    await userEvent.type(modal.getByRole("textbox", { name: "Mensagem" }), "Um modo escuro no leitor");
    await userEvent.type(modal.getByRole("textbox", { name: /Seu email/ }), "eu@exemplo.org");
    await userEvent.click(modal.getByRole("button", { name: "Abrir no email" }));
    await expect(args.onSend).toHaveBeenCalledTimes(1);
    const mailto = (args.onSend as ReturnType<typeof fn>).mock.calls[0][0] as string;
    await expect(mailto.startsWith("mailto:contato@exemplo.org?")).toBe(true);
    const query = body(mailto);
    await expect(query.get("subject")).toBe("cadern.in · Sugestão");
    await expect(query.get("body")).toContain("Um modo escuro no leitor");
    await expect(query.get("body")).toContain("Email para resposta: eu@exemplo.org");
    await expect(query.get("body")).toContain("FirebaseError: Missing or insufficient permissions.");
    // Then it says where the message went, in case no email app opened.
    await expect(await modal.findByRole("status")).toHaveTextContent("contato@exemplo.org");
  },
};

export const WithoutDetails: Story = {
  args: { defaultEmail: "conta@exemplo.org" },
  play: async ({ args }) => {
    const modal = await dialog();
    // A signed-in person's email starts filled in.
    await expect(modal.getByRole("textbox", { name: /Seu email/ })).toHaveValue("conta@exemplo.org");
    await userEvent.click(modal.getByRole("radio", { name: "Elogio" }));
    await userEvent.type(modal.getByRole("textbox", { name: "Mensagem" }), "Adorei o caderninho!");
    await userEvent.click(modal.getByRole("checkbox", { name: "Incluir a página e os erros recentes" }));
    await expect(modal.queryByLabelText("Detalhes técnicos")).toBeNull();
    await userEvent.click(modal.getByRole("button", { name: "Abrir no email" }));
    const mailto = (args.onSend as ReturnType<typeof fn>).mock.calls[0][0] as string;
    await expect(body(mailto).get("body")).toBe("Adorei o caderninho!\n\nEmail para resposta: conta@exemplo.org");
  },
};

export const NoErrors: Story = {
  args: { context: { page: "https://cadern.in/", errors: [], userAgent: "Chrome" } },
  play: async () => {
    const modal = await dialog();
    await expect(modal.getByLabelText("Detalhes técnicos")).toHaveTextContent("Erros recentes: nenhum");
  },
};
