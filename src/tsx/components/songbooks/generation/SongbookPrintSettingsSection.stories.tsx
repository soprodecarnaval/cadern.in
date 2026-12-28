import type { Meta, StoryObj } from "@storybook/react";
import { expect, fn, userEvent, within, waitFor } from "@storybook/test";
import { createSongbookCoverPreview } from "../../../../lib/pdfPreview";
import type { NumberedSongbookScoreViewModel } from "../../../../../types/viewModels";
import type { Instrument } from "../../../../../types/instrument";
import { SongbookPrintSettingsSectionView, type SongbookPrintSettingsServices } from "./SongbookPrintSettingsSectionView";
import { bookRevision, songbook, user, numberedItems } from "../../../../../.storybook/fixtures/screens";
import { coverPreviewFixture } from "../../../../../.storybook/fixtures/components";

const imageUrl = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aX1cAAAAASUVORK5CYII=";
const covers = {
  flauta: { path: "old-flauta.png", url: imageUrl },
  trompete: { path: "old-trompete.png", url: imageUrl },
};
// Two songs: one with a tuba part, one with trombone instead (039).
const base = numberedItems.find((item): item is NumberedSongbookScoreViewModel => item.type === "score")!;
const song = (id: string, index: number, instruments: Instrument[]): NumberedSongbookScoreViewModel => ({
  ...base,
  index,
  score: { ...base.score, id, latestRevision: { ...base.score.latestRevision, parts: instruments.map((instrument) => ({
    ...base.score.latestRevision.parts[0], instrument,
  })) } },
});
const items = [
  { type: "section" as const, title: "Sambas" },
  song("a", 1, ["flauta", "trompete", "tuba"]),
  song("b", 2, ["flauta", "trompete", "trombone"]),
];
const saveCovers = fn<typeof import("../../../../lib/songbookCovers").saveSongbookCovers>((input) => {
  const result: Awaited<ReturnType<typeof import("../../../../lib/songbookCovers").saveSongbookCovers>> = { ...covers };
  for (const instrument of input.removed) { delete result[instrument]; }
  for (const instrument of input.added.keys()) { result[instrument] = { path: "new-cover.png", url: imageUrl + "#saved" }; }
  return Promise.resolve(result);
});
const savePrint = fn<typeof import("../../../../lib/db").saveSongbookPrintSettings>(() => Promise.resolve("book-revision-3"));
const services = (overrides: Partial<SongbookPrintSettingsServices> = {}): SongbookPrintSettingsServices => ({
  saveSongbookPrintSettings: savePrint,
  saveSongbookCovers: saveCovers,
  createCoverPreview: fn(coverPreviewFixture),
  ...overrides,
});
const meta = {
  title: "Components/SongbookPrintSettingsSection",
  component: SongbookPrintSettingsSectionView,
  args: {
    currentUser: user,
    services: services(),
    songbook,
    revision: { ...bookRevision, covers },
    items,
    onSaved: fn(),
  },
} satisfies Meta<typeof SongbookPrintSettingsSectionView>;
export default meta;
type Story = StoryObj<typeof SongbookPrintSettingsSectionView>;

const body = () => within(document.body);
async function settings() {
  // Reachable again once a dialog over it has closed.
  return within(await body().findByRole("region", { name: "Configurações de PDF e impressão" }));
}
async function open(_canvasElement: HTMLElement, instrument = "flauta") {
  await userEvent.click((await settings()).getByRole("button", { name: `Capa de ${instrument}` }));
  const dialog = await body().findByRole("dialog", { name: /^Capa ·/ });
  await waitFor(() => expect(dialog).toBeVisible());
  return within(dialog);
}
async function selectImage(dialog: Awaited<ReturnType<typeof open>>, type = "image/png") {
  const bytes = Uint8Array.from(atob(imageUrl.split(",")[1]), (char) => char.charCodeAt(0));
  const file = new File([bytes], type === "image/png" ? "nova-capa.png" : "nova-capa.jpg", { type });
  await userEvent.upload(dialog.getByLabelText("Selecionar imagem"), file);
  await waitFor(() => expect(dialog.getByRole("button", { name: "Confirmar" })).toBeEnabled());
  return file;
}
// The cover's dialog has closed.
async function closed() {
  await waitFor(() => expect(body().queryByRole("dialog", { name: /^Capa ·/ })).toBeNull());
  return settings();
}

export const Ready: Story = {
  play: async () => {
    const section = await settings();
    // Only a test print from here, and nothing to save until something changes.
    await expect(section.queryByRole("button", { name: /Gerar/ })).toBeNull();
    await expect(section.getByRole("button", { name: "Imprimir teste" })).toBeEnabled();
    await expect(section.getByRole("button", { name: "Salvar" })).toBeDisabled();
    await expect(section.getByRole("checkbox", { name: "Usar trombone nas músicas sem tuba (+1)" })).not.toBeChecked();
  },
};
export const TestPrint: Story = {
  play: async ({ args }) => {
    let section = await settings();
    // The test print uses the settings as they are here, not yet saved.
    // Bombardino has no parts of its own: only the fallback offers it.
    await userEvent.click(section.getByRole("checkbox", { name: "Usar trombone nas músicas sem bombardino (+1)" }));
    await userEvent.click(section.getByRole("button", { name: "Imprimir teste" }));
    const print = await body().findByRole("dialog", { name: `Imprimir ${songbook.title}` });
    await waitFor(() => expect(print).toBeVisible());
    const fallback = await within(print).findByRole("checkbox", { name: /bombardino \(com trombone\)/i });
    await waitFor(() => expect(fallback).toBeVisible());
    // Closing it keeps the draft.
    // The footer's, after the header's close button of the same name.
    await userEvent.click(within(print).getAllByRole("button", { name: "Fechar" }).at(-1)!);
    section = await settings();
    await expect(section.getByRole("checkbox", { name: "Usar trombone nas músicas sem bombardino (+1)" })).toBeChecked();
    await expect(args.services.saveSongbookPrintSettings).not.toHaveBeenCalled();
  },
};
export const SaveSettings: Story = {
  play: async ({ args }) => {
    const section = await settings();
    // Tuba eb and bombardino get the same offer; only tuba is turned on.
    await expect(section.getByRole("checkbox", { name: "Usar trombone nas músicas sem bombardino (+1)" })).toBeVisible();
    await userEvent.click(section.getByRole("checkbox", { name: "Usar trombone nas músicas sem tuba (+1)" }));
    await userEvent.click(section.getByRole("checkbox", { name: "Cartilha anti-assédio" }));
    await userEvent.click(section.getByRole("button", { name: "Salvar" }));
    await expect(args.services.saveSongbookPrintSettings).toHaveBeenCalledWith(
      songbook,
      { fallbacks: ["tuba"], backSheetPageNumber: false, antiAssedioPages: true },
      user.uid,
    );
    await waitFor(() => expect(args.onSaved).toHaveBeenCalled());
    // What was saved stays, with nothing left to save.
    await expect(section.getByRole("checkbox", { name: "Cartilha anti-assédio" })).toBeChecked();
    await expect(section.getByRole("button", { name: "Salvar" })).toBeDisabled();
  },
};
/** Before the conversion, the trumpet card says when the old pirata can go on the back (029). */
export const TrumpetBackBeforeConversion: Story = {
  play: async () => {
    const section = await settings();
    await expect(section.getByText("O verso com o pirata antigo fica disponível depois da conversão para o pirata novo.")).toBeVisible();
    await expect(section.queryByRole("radio", { name: /Pirata antigo/ })).toBeNull();
  },
};
/** A songbook with songs converted, here or in another songbook, chooses the trumpet's back page and saves it with the version (029). */
export const TrumpetBackLegacy: Story = {
  args: { items: items.map((item) => {
    if (item.type !== "score") {return item;}
    const { latestRevision } = item.score;
    return { ...item, score: { ...item.score, latestRevision: { ...latestRevision, parts: latestRevision.parts.map((part) =>
      part.instrument === "trompete"
        ? { ...part, legacyTrumpet: { svg: part.svg, midi: part.midi, origin: { songbookId: "another-book", baseRevisionId: "v1" } } }
        : part) } } };
  }) },
  play: async ({ args }) => {
    const section = await settings();
    await expect(section.getByRole("radio", { name: "Página de número" })).toBeChecked();
    await expect(section.getByRole("checkbox", { name: "Página de número no verso" })).toBeInTheDocument();
    await userEvent.click(section.getByRole("radio", { name: /Pirata antigo/ }));
    await expect(section.getByRole("radio", { name: /Pirata antigo/ })).toHaveAccessibleDescription(
      "Cada música sai com o pirata novo na frente e o antigo no verso.");
    await expect(section.getByRole("checkbox", { name: "Página de número no verso dos outros instrumentos" })).toBeInTheDocument();
    await userEvent.click(section.getByRole("button", { name: "Salvar" }));
    await expect(args.services.saveSongbookPrintSettings).toHaveBeenCalledWith(
      songbook,
      { fallbacks: [], backSheetPageNumber: false, antiAssedioPages: false, trumpetBack: "legacy" },
      user.uid,
    );
  },
};
export const SavedSettings: Story = {
  args: { revision: { ...bookRevision, covers, print: { fallbacks: ["tuba"], backSheetPageNumber: true, antiAssedioPages: false } } },
  play: async () => {
    const section = await settings();
    await expect(section.getByRole("checkbox", { name: "Usar trombone nas músicas sem tuba (+1)" })).toBeChecked();
    await expect(section.getByRole("checkbox", { name: "Página de número no verso" })).toBeChecked();
    // Turning a setting back on and off again leaves nothing to save.
    await userEvent.click(section.getByRole("checkbox", { name: "Página de número no verso" }));
    await expect(section.getByRole("button", { name: "Salvar" })).toBeEnabled();
    await userEvent.click(section.getByRole("checkbox", { name: "Página de número no verso" }));
    await expect(section.getByRole("button", { name: "Salvar" })).toBeDisabled();
  },
};
export const CancelDiscards: Story = {
  play: async ({ args }) => {
    const section = await settings();
    await userEvent.click(section.getByRole("checkbox", { name: "Página de número no verso" }));
    await userEvent.click(section.getByRole("button", { name: "Cancelar" }));
    await expect(section.getByRole("checkbox", { name: "Página de número no verso" })).not.toBeChecked();
    await expect(section.getByRole("button", { name: "Cancelar" })).toBeDisabled();
    await expect(args.services.saveSongbookPrintSettings).not.toHaveBeenCalled();
  },
};
export const SaveFailure: Story = {
  args: {
    services: services({
      saveSongbookPrintSettings: () => Promise.reject(new Error("Não foi possível ler a versão atual. Tente novamente.")),
    }),
  },
  play: async ({ args }) => {
    const section = await settings();
    await userEvent.click(section.getByRole("checkbox", { name: "Cartilha anti-assédio" }));
    await userEvent.click(section.getByRole("button", { name: "Salvar" }));
    await expect(await section.findByRole("alert")).toHaveTextContent("Não foi possível ler a versão atual.");
    await expect(section.getByRole("checkbox", { name: "Cartilha anti-assédio" })).toBeChecked();
    await expect(args.onSaved).not.toHaveBeenCalled();
  },
};
export const SavingSettings: Story = {
  args: {
    services: services({ saveSongbookPrintSettings: () => new Promise<string>(() => undefined) }),
  },
  play: async () => {
    const section = await settings();
    await userEvent.click(section.getByRole("checkbox", { name: "Cartilha anti-assédio" }));
    await userEvent.click(section.getByRole("button", { name: "Salvar" }));
    await expect(await section.findByRole("button", { name: /Salvando/ })).toBeDisabled();
    await expect(section.getByRole("button", { name: "Cancelar" })).toBeDisabled();
  },
};
export const KeepsDraftAcrossCover: Story = {
  play: async ({ canvasElement }) => {
    const before = await settings();
    await userEvent.click(before.getByRole("checkbox", { name: "Página de número no verso" }));
    const cover = await open(canvasElement);
    await userEvent.click(cover.getByRole("button", { name: "Cancelar" }));
    const after = await closed();
    await expect(after.getByRole("checkbox", { name: "Página de número no verso" })).toBeChecked();
  },
};

export const ExistingCover: Story = {
  play: async ({ canvasElement }) => {
    const dialog = await open(canvasElement);
    await expect(await dialog.findByTitle("Prévia da capa no PDF")).toBeVisible();
    await expect(dialog.getByRole("button", { name: "Confirmar" })).toBeDisabled();
  },
};
export const NoCover: Story = {
  args: { revision: { ...bookRevision, covers: {} } },
  play: async ({ canvasElement }) => {
    const dialog = await open(canvasElement);
    await expect(await dialog.findByTitle("Prévia da capa no PDF")).toBeVisible();
    await expect(dialog.getByText(/Nenhuma imagem salva/)).toBeVisible();
    await expect(dialog.queryByRole("button", { name: "Remover capa" })).toBeNull();
  },
};
export const ReplaceAndCancel: Story = {
  play: async ({ canvasElement, args }) => {
    const dialog = await open(canvasElement);
    await selectImage(dialog);
    await userEvent.click(dialog.getByRole("button", { name: "Cancelar" }));
    await closed();
    await expect(args.services.saveSongbookCovers).not.toHaveBeenCalled();
    const reopened = await open(canvasElement);
    await expect(reopened.getByText("Capa salva para este instrumento.")).toBeVisible();
  },
};
export const EscapeDiscardsDraft: Story = {
  play: async ({ canvasElement, args }) => {
    const dialog = await open(canvasElement);
    await selectImage(dialog);
    await userEvent.keyboard("{Escape}");
    await closed();
    await expect(args.services.saveSongbookCovers).not.toHaveBeenCalled();
    const other = await open(canvasElement, "trompete");
    await expect(other.getByText("Capa salva para este instrumento.")).toBeVisible();
    await expect(other.queryByText("nova-capa.png")).toBeNull();
  },
};
export const CloseDiscardsDraft: Story = {
  play: async ({ canvasElement, args }) => {
    const dialog = await open(canvasElement);
    await selectImage(dialog);
    await userEvent.click(dialog.getByRole("button", { name: "Close" }));
    await closed();
    await expect(args.services.saveSongbookCovers).not.toHaveBeenCalled();
  },
};
// A cover waits for Salvar, and is saved with whatever else changed, once.
export const SaveImage: Story = {
  play: async ({ canvasElement, args }) => {
    const dialog = await open(canvasElement);
    const file = await selectImage(dialog);
    await userEvent.click(dialog.getByRole("button", { name: "Confirmar" }));
    const section = await closed();
    await expect(args.services.saveSongbookCovers).not.toHaveBeenCalled();
    await userEvent.click(section.getByRole("checkbox", { name: "Página de número no verso" }));
    await userEvent.click(section.getByRole("button", { name: "Salvar" }));
    await waitFor(() => expect(args.onSaved).toHaveBeenCalledTimes(1));
    await expect(args.services.saveSongbookCovers).toHaveBeenCalledTimes(1);
    await expect(args.services.saveSongbookCovers).toHaveBeenCalledWith(expect.objectContaining({
      added: new Map([["flauta", file]]),
      removed: [],
      print: { fallbacks: [], backSheetPageNumber: true, antiAssedioPages: false },
    }));
    await expect(args.services.saveSongbookPrintSettings).not.toHaveBeenCalled();
    await expect(section.getByRole("button", { name: "Salvar" })).toBeDisabled();
  },
};
export const SaveJpeg: Story = {
  play: async ({ canvasElement, args }) => {
    const dialog = await open(canvasElement, "trompete");
    const file = await selectImage(dialog, "image/jpeg");
    await userEvent.click(dialog.getByRole("button", { name: "Confirmar" }));
    await userEvent.click((await closed()).getByRole("button", { name: "Salvar" }));
    await expect(args.services.saveSongbookCovers).toHaveBeenCalledWith({
      songbook, added: new Map([["trompete", file]]), removed: [], user,
    });
  },
};
export const SaveRemoval: Story = {
  play: async ({ canvasElement, args }) => {
    const dialog = await open(canvasElement);
    await userEvent.click(dialog.getByRole("button", { name: "Remover capa" }));
    await waitFor(() => expect(dialog.getByRole("button", { name: "Confirmar" })).toBeEnabled());
    await userEvent.click(dialog.getByRole("button", { name: "Confirmar" }));
    const section = await closed();
    // Already without a cover here, but not saved.
    await expect(section.getByRole("button", { name: "Capa de flauta" })).toHaveTextContent(/^Capa$/);
    await expect(args.services.saveSongbookCovers).not.toHaveBeenCalled();
    await userEvent.click(section.getByRole("button", { name: "Salvar" }));
    await expect(args.services.saveSongbookCovers).toHaveBeenCalledWith(expect.objectContaining({ added: new Map(), removed: ["flauta"] }));
    await waitFor(() => expect(section.getByRole("button", { name: "Salvar" })).toBeDisabled());
    await expect(section.getByRole("button", { name: "Capa de flauta" })).toHaveTextContent(/^Capa$/);
  },
};
export const CancelDiscardsCover: Story = {
  play: async ({ canvasElement, args }) => {
    const dialog = await open(canvasElement);
    await userEvent.click(dialog.getByRole("button", { name: "Remover capa" }));
    await waitFor(() => expect(dialog.getByRole("button", { name: "Confirmar" })).toBeEnabled());
    await userEvent.click(dialog.getByRole("button", { name: "Confirmar" }));
    const section = await closed();
    await userEvent.click(section.getByRole("button", { name: "Cancelar" }));
    await expect(section.getByRole("button", { name: "Capa de flauta" })).toHaveTextContent("✓ Trocar capa");
    await expect(section.getByRole("button", { name: "Salvar" })).toBeDisabled();
    await expect(args.services.saveSongbookCovers).not.toHaveBeenCalled();
  },
};
export const InvalidFile: Story = {
  play: async ({ canvasElement, args }) => {
    const dialog = await open(canvasElement);
    const uploader = userEvent.setup({ applyAccept: false });
    await uploader.upload(dialog.getByLabelText("Selecionar imagem"), new File(["bad"], "cover.gif", { type: "image/gif" }));
    await expect(await dialog.findByText(/Selecione uma imagem PNG ou JPEG/)).toBeVisible();
    await expect(dialog.getByRole("button", { name: "Confirmar" })).toBeDisabled();
    await expect(args.services.saveSongbookCovers).not.toHaveBeenCalled();
  },
};
export const PreviewLoading: Story = {
  args: { services: services({ createCoverPreview: () => new Promise<string>(() => undefined) }) },
  play: async ({ canvasElement }) => {
    const dialog = await open(canvasElement);
    await expect(dialog.getByLabelText("Carregando prévia")).toBeVisible();
  },
};
export const PreviewRetry: Story = {
  beforeEach: (context) => {
    context.args.services = services({ createCoverPreview: fn(coverPreviewFixture).mockRejectedValueOnce(new Error("offline")) });
  },
  play: async ({ canvasElement }) => {
    const dialog = await open(canvasElement);
    await userEvent.click(await dialog.findByRole("button", { name: "Tentar novamente" }));
    await expect(await dialog.findByTitle("Prévia da capa no PDF")).toBeVisible();
  },
};
export const SaveFailureRetry: Story = {
  beforeEach: (context) => {
    context.args.services = services({ saveSongbookCovers: fn(saveCovers).mockRejectedValueOnce(new Error("Falha ao salvar. Tente novamente.")) });
  },
  play: async ({ canvasElement, args }) => {
    const dialog = await open(canvasElement);
    const file = await selectImage(dialog);
    await userEvent.click(dialog.getByRole("button", { name: "Confirmar" }));
    const section = await closed();
    await userEvent.click(section.getByRole("button", { name: "Salvar" }));
    await expect(await section.findByText("Falha ao salvar. Tente novamente.")).toBeVisible();
    // The chosen image is kept.
    const reopened = await open(canvasElement);
    await expect(reopened.getByText(file.name)).toBeVisible();
    await userEvent.click(reopened.getByRole("button", { name: "Cancelar" }));
    await userEvent.click((await closed()).getByRole("button", { name: "Salvar" }));
    await waitFor(() => expect(args.onSaved).toHaveBeenCalledTimes(1));
    await expect(args.services.saveSongbookCovers).toHaveBeenCalledTimes(2);
  },
};
export const Saving: Story = {
  args: { services: services({ saveSongbookCovers: fn(() => new Promise<typeof covers>(() => undefined)) }) },
  play: async ({ canvasElement, args }) => {
    const dialog = await open(canvasElement);
    await selectImage(dialog);
    await userEvent.click(dialog.getByRole("button", { name: "Confirmar" }));
    const section = await closed();
    await userEvent.dblClick(section.getByRole("button", { name: "Salvar" }));
    await expect(await section.findByRole("button", { name: /Salvando/ })).toBeDisabled();
    await expect(section.getByRole("button", { name: "Cancelar" })).toBeDisabled();
    await expect(section.getByRole("button", { name: "Capa de flauta" })).toBeDisabled();
    await expect(args.services.saveSongbookCovers).toHaveBeenCalledTimes(1);
  },
};
export const LoggedOut: Story = {
  args: { currentUser: null },
  play: async () => {
    const section = await settings();
    await expect(section.queryByRole("button", { name: /Capa de/ })).toBeNull();
    await expect(section.getByRole("button", { name: "Salvar" })).toBeDisabled();
  },
};

export const InferredCover: Story = {
  args: { services: services({ createCoverPreview: createSongbookCoverPreview }), revision: { ...bookRevision, covers: {} } },
  play: async ({ canvasElement }) => {
    const dialog = await open(canvasElement);
    await expect(await dialog.findByTitle("Prévia da capa no PDF")).toBeVisible();
    await expect(dialog.getByRole("button", { name: "Confirmar" })).toBeDisabled();
  },
};
