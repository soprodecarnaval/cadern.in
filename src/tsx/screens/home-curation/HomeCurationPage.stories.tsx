import type { Meta, StoryObj } from "@storybook/react";
import { expect, fn, userEvent, waitFor, within } from "@storybook/test";
import { HomeCurationPageView } from "./HomeCurationPageView";

const choices = [
  { id: "carnaval", title: "Carnaval 2026", projectTitle: "Na Tora" },
  { id: "junina", title: "Festa Junina 2024", projectTitle: "Carnaval BH" },
  { id: "ensaio", title: "Músicas de ensaio", projectTitle: "Garota" },
];

const meta = {
  title: "Screens/HomeCurationPage",
  component: HomeCurationPageView,
  parameters: { route: "/curadoria", routePath: "/curadoria", fullScreen: true },
  args: {
    state: { status: "ready", choices, initialIds: ["carnaval", "junina"], configured: true },
    onSave: fn((_ids: string[]) => Promise.resolve()),
    onRetry: fn(),
  },
} satisfies Meta<typeof HomeCurationPageView>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Ready: Story = {};

export const EditAndSave: Story = {
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    const save = canvas.getByRole("button", { name: "Salvar destaques" });
    await expect(save).toBeDisabled();
    const handle = canvas.getByRole("button", { name: /^Mover: Carnaval 2026/ });
    const region = within(canvas.getByRole("region", { name: /^Em destaque/ }));
    handle.focus();
    await userEvent.keyboard(" {ArrowDown}");
    await waitFor(() => expect(region.getAllByRole("listitem")[0]).toHaveTextContent("Festa Junina 2024"));
    await userEvent.keyboard(" ");
    await waitFor(() => expect(handle).toHaveFocus());
    await userEvent.type(canvas.getByRole("searchbox"), "musicas{Enter}");
    await expect(args.onSave).not.toHaveBeenCalled();
    const add = canvas.getByRole("button", { name: /^Adicionar: Músicas de ensaio/ });
    await expect(add.textContent).toBe("");
    add.focus();
    await userEvent.keyboard("{Enter}");
    await userEvent.click(save);
    await expect(await canvas.findByText("Destaques salvos.")).toBeVisible();
    await expect(args.onSave).toHaveBeenCalledWith(["junina", "carnaval", "ensaio"]);
  },
};

export const CancelReorder: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const region = within(canvas.getByRole("region", { name: /^Em destaque/ }));
    const handle = region.getByRole("button", { name: /^Mover: Carnaval 2026/ });
    handle.focus();
    await userEvent.keyboard(" {ArrowDown}");
    await waitFor(() => expect(region.getAllByRole("listitem")[0]).toHaveTextContent("Festa Junina 2024"));
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(region.getAllByRole("listitem")[0]).toHaveTextContent("Carnaval 2026"));
    await expect(canvas.getByRole("button", { name: "Salvar destaques" })).toBeDisabled();
  },
};

export const UnavailableEntryAndSaveError: Story = {
  args: {
    state: { status: "ready", choices, initialIds: ["missing"], configured: true },
    onSave: fn((_ids: string[]): Promise<void> => Promise.reject(new Error("Fixture: save failed"))),
  },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    const save = canvas.getByRole("button", { name: "Salvar destaques" });
    await expect(save).toBeDisabled();
    const remove = canvas.getByRole("button", { name: "Remover: Caderninho indisponível" });
    await expect(remove.textContent).toBe("");
    await userEvent.click(remove);
    await userEvent.click(save);
    await expect(await canvas.findByRole("alert")).toHaveTextContent("Não foi possível salvar");
    await expect(canvas.getByText("Nenhum caderninho selecionado.")).toBeVisible();
    await expect(save).toBeEnabled();
    await expect(args.onSave).toHaveBeenCalledWith([]);
  },
};

export const FirstSave: Story = {
  args: { state: { status: "ready", choices, initialIds: ["carnaval"], configured: false } },
  play: async ({ args, canvasElement }) => {
    await userEvent.click(within(canvasElement).getByRole("button", { name: "Salvar destaques" }));
    await expect(args.onSave).toHaveBeenCalledWith(["carnaval"]);
  },
};

export const Loading: Story = { args: { state: { status: "loading" } } };
export const LoadingError: Story = { args: { state: { status: "error" } } };
