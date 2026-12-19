import type { Meta, StoryObj } from "@storybook/react";
import { expect, fn, screen, userEvent, waitFor, within } from "@storybook/test";
import {
  type NewVersionRow,
  SongbookNewVersionsModalView,
} from "./SongbookNewVersionsModalView";

const revision = (
  id: string,
  label: string,
  revisionNumber: number,
  date: string,
  uploaderName: string | null,
  extra: { notes?: string; reformat?: boolean } = {},
) => ({
  id,
  label,
  revisionNumber,
  uploadedAt: new Date(`${date}T12:00:00`),
  uploaderName,
  notes: extra.notes ?? "",
  reformat: extra.reformat ?? false,
});

const rows: NewVersionRow[] = [
  {
    scoreId: "cidade",
    index: 2,
    title: "Cidade Maravilhosa",
    composer: "André Filho",
    pinned: revision("cidade-3", "v3", 3, "2026-02-12", "Ana Lima"),
    latest: revision("cidade-5", "v5", 5, "2026-12-03", "Bruno Santos", {
      notes: "Corrige a nota do trompete no compasso 18; troca a introdução.",
    }),
  },
  {
    scoreId: "mamae",
    index: 3,
    title: "Mamãe Eu Quero",
    composer: "Vicente Paiva",
    pinned: revision("mamae-1", "v1", 1, "2026-01-20", "Carla Souza"),
    latest: revision("mamae-2", "v2", 2, "2026-12-10", "Carla Souza", { reformat: true }),
  },
  {
    scoreId: "abre-alas",
    index: 4,
    title: "Ó Abre Alas (arr. metais)",
    composer: "Chiquinha Gonzaga",
    pinned: revision("abre-4", "outro-bloco/v4", 4, "2025-11-05", null),
    latest: revision("abre-7", "outro-bloco/v7", 7, "2026-12-14", null, {
      notes: "Nova parte de tuba; revisão geral das dinâmicas.",
    }),
  },
];

const meta = {
  title: "Components/SongbookNewVersionsModal",
  component: SongbookNewVersionsModalView,
  args: {
    show: true,
    rows,
    focusScoreId: null,
    onRetry: fn(),
    onSave: fn(() => Promise.resolve(13)),
    onClose: fn(),
  },
} satisfies Meta<typeof SongbookNewVersionsModalView>;
export default meta;
type Story = StoryObj<typeof meta>;

// Once faded in: its text isn't visible before.
const dialog = async () => {
  const element = await screen.findByRole("dialog", { name: "Partituras com nova versão" });
  await waitFor(() => expect(element).toBeVisible());
  return within(element);
};

export const NothingChecked: Story = {
  play: async () => {
    const modal = await dialog();
    for (const box of modal.getAllByRole("checkbox")) {
      await expect(box).not.toBeChecked();
    }
    await expect(modal.getByRole("button", { name: "Atualizar" })).toBeDisabled();
    await expect(modal.getByText("Nenhuma marcada.")).toBeVisible();
    await expect(modal.queryByRole("checkbox", { name: /marcar todas/i })).toBeNull();
    // Both versions, opened in another tab.
    const latest = modal.getByRole("link", {
      name: "Cidade Maravilhosa: versão mais recente, v5 (abre em outra aba)",
    });
    await expect(latest).toHaveAttribute("href", "/partituras/cidade/versoes/cidade-5");
    await expect(latest).toHaveAttribute("target", "_blank");
    await expect(
      modal.getByRole("link", {
        name: "Cidade Maravilhosa: versão no caderninho, v3 (abre em outra aba)",
      }),
    ).toHaveAttribute("href", "/partituras/cidade/versoes/cidade-3");
    await expect(modal.getByText(/2 versões depois/)).toBeVisible();
    await expect(modal.getByText("reformatação")).toBeVisible();
  },
};

export const CheckedWithAutomaticNote: Story = {
  play: async () => {
    const modal = await dialog();
    await userEvent.click(modal.getByRole("checkbox", { name: /Cidade Maravilhosa/ }));
    await userEvent.click(modal.getByRole("checkbox", { name: /Ó Abre Alas/ }));
    await expect(modal.getByText("2 de 3 marcadas.")).toBeVisible();
    const note = modal.getByRole("textbox", { name: "O que mudou nesta versão? (opcional)" });
    await expect(note).toHaveAttribute(
      "placeholder",
      "atualiza: Cidade Maravilhosa, Ó Abre Alas (arr. metais)",
    );
    await expect(modal.getByRole("button", { name: "Atualizar 2" })).toBeEnabled();
  },
};

const save = fn(() => Promise.resolve(13));
export const SaveChecked: Story = {
  args: { onSave: save },
  play: async () => {
    save.mockClear();
    const modal = await dialog();
    await userEvent.click(modal.getByRole("checkbox", { name: /Cidade Maravilhosa/ }));
    await userEvent.click(modal.getByRole("checkbox", { name: /Ó Abre Alas/ }));
    await userEvent.type(
      modal.getByRole("textbox", { name: "O que mudou nesta versão? (opcional)" }),
      "Para o ensaio de janeiro",
    );
    await userEvent.click(modal.getByRole("button", { name: "Atualizar 2" }));
    await expect(save).toHaveBeenCalledTimes(1);
    await expect(save).toHaveBeenCalledWith(["cidade", "abre-alas"], "Para o ensaio de janeiro");
    await expect(
      await modal.findByText(
        "Caderninho salvo como versão #13: Cidade Maravilhosa, Ó Abre Alas (arr. metais).",
      ),
    ).toBeVisible();
    // Saved scores leave the list; the rest stay unchecked, the note clears.
    await expect(modal.queryByRole("checkbox", { name: /Cidade Maravilhosa/ })).toBeNull();
    await expect(modal.getByRole("checkbox", { name: /Mamãe Eu Quero/ })).not.toBeChecked();
    await expect(
      modal.getByRole("textbox", { name: "O que mudou nesta versão? (opcional)" }),
    ).toHaveValue("");
    await expect(modal.queryByRole("button", { name: "Cancelar" })).toBeNull();
  },
};

export const Saving: Story = {
  args: { onSave: fn(() => new Promise<number>(() => undefined)) },
  play: async () => {
    const modal = await dialog();
    await userEvent.click(modal.getByRole("checkbox", { name: /Mamãe Eu Quero/ }));
    await userEvent.click(modal.getByRole("button", { name: "Atualizar 1" }));
    await expect(await modal.findByRole("button", { name: "Salvando…" })).toBeDisabled();
    await expect(modal.getByRole("button", { name: "Cancelar" })).toBeDisabled();
    await expect(modal.getByRole("checkbox", { name: /Mamãe Eu Quero/ })).toBeDisabled();
  },
};

export const SaveError: Story = {
  args: { onSave: fn(() => Promise.reject(new Error("offline"))) },
  play: async () => {
    const modal = await dialog();
    await userEvent.click(modal.getByRole("checkbox", { name: /Mamãe Eu Quero/ }));
    await userEvent.type(
      modal.getByRole("textbox", { name: "O que mudou nesta versão? (opcional)" }),
      "Nota",
    );
    await userEvent.click(modal.getByRole("button", { name: "Atualizar 1" }));
    await expect(
      await modal.findByText("Não foi possível salvar. Nada foi alterado; tente de novo."),
    ).toBeVisible();
    await expect(modal.getByRole("checkbox", { name: /Mamãe Eu Quero/ })).toBeChecked();
    await expect(
      modal.getByRole("textbox", { name: "O que mudou nesta versão? (opcional)" }),
    ).toHaveValue("Nota");
    await expect(modal.getByRole("button", { name: "Atualizar 1" })).toBeEnabled();
  },
};

export const FocusedScore: Story = {
  args: { focusScoreId: "abre-alas" },
  play: async () => {
    const modal = await dialog();
    const box = modal.getByRole("checkbox", { name: /Ó Abre Alas/ });
    await waitFor(() => expect(box).toHaveFocus());
    await expect(box).not.toBeChecked();
  },
};

const close = fn();
export const AllUpdated: Story = {
  args: { rows: [], onClose: close },
  play: async () => {
    close.mockClear();
    const modal = await dialog();
    await expect(
      modal.getByText("Todas as partituras estão na versão mais recente."),
    ).toBeVisible();
    await expect(modal.queryByRole("textbox")).toBeNull();
    // The header's × shares the name; the footer's comes last.
    const buttons = modal.getAllByRole("button", { name: "Fechar" });
    await userEvent.click(buttons[buttons.length - 1]);
    await expect(close).toHaveBeenCalled();
  },
};

export const Loading: Story = {
  args: { rows: "loading" },
  play: async () => {
    const modal = await dialog();
    await expect(modal.getByText("Carregando as versões…")).toBeVisible();
    await expect(modal.queryByRole("checkbox")).toBeNull();
  },
};

const retry = fn();
export const LoadError: Story = {
  args: { rows: "error", onRetry: retry },
  play: async () => {
    retry.mockClear();
    const modal = await dialog();
    await expect(modal.getByText("Não foi possível carregar as versões.")).toBeVisible();
    await userEvent.click(modal.getByRole("button", { name: "Tentar de novo" }));
    await expect(retry).toHaveBeenCalled();
  },
};
