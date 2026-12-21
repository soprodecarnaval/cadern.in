import type { Meta, StoryObj } from "@storybook/react";
import { expect, fn, userEvent, within } from "@storybook/test";
import { ConvertSongbookButton } from "./ConvertSongbookButton";

const meta = {
  title: "Components/ConvertSongbookButton",
  component: ConvertSongbookButton,
  args: {
    isPublished: true,
    rerun: false,
    onConvert: fn(() => Promise.resolve({ revisionId: "r2", converted: ["Marcha"], outsideBase: ["Samba novo"] })),
    onDone: fn(),
  },
} satisfies Meta<typeof ConvertSongbookButton>;
export default meta;
type Story = StoryObj<typeof ConvertSongbookButton>;

export const Published: Story = {
  play: async ({ args, canvasElement }) => {
    await userEvent.click(within(canvasElement).getByRole("button", { name: "Converter piratas por posição" }));
    const dialog = within(await within(document.body).findByRole("dialog"));
    await expect(dialog.getByRole("alert")).toHaveTextContent("A nova versão ficará pública");
    await userEvent.click(dialog.getByRole("button", { name: "Converter" }));
    await expect(await dialog.findByRole("status")).toHaveTextContent("Nova versão criada");
    await expect(await dialog.findByText("Samba novo")).toBeInTheDocument();
    await userEvent.click(dialog.getByRole("button", { name: "Concluir" }));
    await expect(args.onDone).toHaveBeenCalledTimes(1);
  },
};

export const Converting: Story = {
  args: {
    isPublished: false,
    rerun: true,
    onConvert: (report) => {
      report({ stage: "converting", done: 1, total: 3, title: "Marcha" });
      return new Promise(() => { /* Wait for the upload. */ });
    },
  },
  play: async ({ canvasElement }) => {
    await userEvent.click(within(canvasElement).getByRole("button", { name: "Refazer piratas por posição" }));
    const dialog = within(await within(document.body).findByRole("dialog"));
    await expect(dialog.queryByRole("alert")).toBeNull();
    await userEvent.click(dialog.getByRole("button", { name: "Converter" }));
    await expect(await dialog.findByRole("status")).toHaveTextContent("Convertendo 2 de 3: Marcha");
    await expect(dialog.getByRole("button", { name: "Cancelar" })).toBeDisabled();
  },
};

export const Failed: Story = {
  args: { isPublished: false, onConvert: () => Promise.reject(new Error("Marcha: parte ambígua.")) },
  play: async ({ canvasElement }) => {
    await userEvent.click(within(canvasElement).getByRole("button", { name: "Converter piratas por posição" }));
    const dialog = within(await within(document.body).findByRole("dialog"));
    await userEvent.click(dialog.getByRole("button", { name: "Converter" }));
    await expect(await dialog.findByRole("alert")).toHaveTextContent("Marcha: parte ambígua.");
  },
};
