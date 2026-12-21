import type { Meta, StoryObj } from "@storybook/react";
import { expect, fn, userEvent, within } from "@storybook/test";
import { ConvertSongbookBanner } from "./ConvertSongbookBanner";

const titles = Array.from({ length: 119 }, (_, index) => `Música ${index + 1}`);

const meta = {
  title: "Components/ConvertSongbookBanner",
  component: ConvertSongbookBanner,
  args: {
    status: { kind: "pending", converted: false, titles },
    revisionNumber: 14,
    isPublished: true,
    onConvert: fn(() => Promise.resolve({ revisionId: "r15", converted: titles, outsideBase: [] })),
    onDone: fn(),
  },
} satisfies Meta<typeof ConvertSongbookBanner>;
export default meta;
type Story = StoryObj<typeof ConvertSongbookBanner>;

/** Not converted yet: the explanation opens in place, and the conversion reports in the banner. */
export const NotConverted: Story = {
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText(/permanece disponível e pode ser impressa no verso/)).toBeInTheDocument();
    const toggle = canvas.getByRole("button", { name: "O que muda?" });
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await userEvent.click(toggle);
    await expect(canvas.getByRole("button", { name: "Fechar" })).toHaveAttribute("aria-expanded", "true");
    await expect(canvas.getByRole("link", { name: "o artigo no nosso blog" })).toHaveAttribute("href", "/artigos/novo-pirata-trompete");
    await expect(canvas.getByText(/a #15 fica pública assim que a conversão terminar/)).toBeInTheDocument();
    await userEvent.click(canvas.getByRole("button", { name: "Converter 119 músicas" }));
    await expect(await canvas.findByRole("status")).toHaveTextContent("Pronto! Versão #15 criada com o pirata novo. 119 músicas convertidas.");
    await userEvent.click(canvas.getByRole("button", { name: "Ver versão #15" }));
    await expect(args.onDone).toHaveBeenCalledTimes(1);
  },
};

/** Progress in place; cancelling writes no version. */
export const Converting: Story = {
  args: {
    onConvert: (report) => {
      report({ stage: "converting", done: 46, total: 119, title: "Maria Maria" });
      return new Promise(() => { /* Still uploading. */ });
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole("button", { name: "Converter 119 músicas" }));
    await expect(await canvas.findByRole("status")).toHaveTextContent("Convertendo 47 de 119: Maria Maria…");
    await userEvent.click(canvas.getByRole("button", { name: "Cancelar" }));
    await expect(await canvas.findByRole("status")).toHaveTextContent("Conversão cancelada. Nenhuma versão do caderninho foi criada.");
    await expect(canvas.getByRole("button", { name: "Converter 119 músicas" })).toBeEnabled();
  },
};

export const Failed: Story = {
  args: { onConvert: () => Promise.reject(new Error("Marcha: parte ambígua.")) },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole("button", { name: "Converter 119 músicas" }));
    await expect(await canvas.findByRole("alert")).toHaveTextContent("Marcha: parte ambígua.");
  },
};

/** Songs added after the conversion. */
export const SongsAdded: Story = {
  args: {
    status: { kind: "pending", converted: true, titles: ["Alala-ô", "Saca Rolhas", "Jardineira"] },
    onConvert: fn(() => Promise.resolve({ revisionId: "r16", converted: ["Alala-ô", "Saca Rolhas", "Jardineira"], outsideBase: [] })),
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText(/3 músicas ainda estão com o pirata antigo:/)).toBeInTheDocument();
    await expect(canvas.queryByRole("button", { name: "O que muda?" })).toBeNull();
    await userEvent.click(canvas.getByRole("button", { name: "Converter 3 músicas" }));
    await expect(await canvas.findByRole("status")).toHaveTextContent("3 músicas convertidas");
  },
};

/** Editors see the banner and who can convert. */
export const Editor: Story = {
  args: { onConvert: undefined },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText("Peça a um administrador do projeto para converter este caderninho.")).toBeInTheDocument();
    await expect(canvas.queryByRole("button", { name: /Converter/ })).toBeNull();
    await expect(canvas.getByRole("button", { name: "O que muda?" })).toBeInTheDocument();
  },
};

/** Opened from the badge of a converted songbook: an administrator converts every song again. */
export const Reconvert: Story = {
  args: { status: { kind: "converted", songs: 119 }, onClose: fn() },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText(/Reconverter refaz todas as 119 músicas a partir do pirata antigo/)).toHaveTextContent(
      "Cria a versão #15, que fica pública assim que a conversão terminar.");
    await userEvent.click(canvas.getByRole("button", { name: "Fechar" }));
    await expect(args.onClose).toHaveBeenCalledTimes(1);
    await userEvent.click(canvas.getByRole("button", { name: "Reconverter todas as músicas" }));
    await expect(await canvas.findByRole("status")).toHaveTextContent("Pronto! Versão #15 criada com o pirata novo.");
  },
};
