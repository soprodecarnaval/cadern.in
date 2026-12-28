import { pinnedVersionItems } from "../../../../../.storybook/fixtures/components";
import { availableScoreDoc, score } from "../../../../../.storybook/fixtures/screens";
import type { Meta, StoryObj } from "@storybook/react";
import { expect, fireEvent, fn, screen, userEvent, within, waitFor } from "@storybook/test";
import { toScoreRevisionViewModel } from "../../../../lib/viewModels";
import { SongbookManagePageView } from "./SongbookManagePageView";
import {
  bookRevision,
  generate,
  pending,
  revisionDoc,
  services,
  songbook,
  songbookComponents,
  user,
} from "../../../../../.storybook/fixtures/screens";
const meta = {
  title: "Screens/SongbookManagePage",
  component: SongbookManagePageView,
  parameters: {
    route: "/bloco-exemplo/carnaval/gerenciar",
    // Both /gerenciar and /editar render this page.
    routePath: "/:slug/:songbookSlug/:view",
  },
  args: {
    services: { ...services, generateSongbookPdfs: generate },
    currentUser: user,
    role: "owner",
    components: songbookComponents,
  },
} satisfies Meta<typeof SongbookManagePageView>;
export default meta;
type Story = StoryObj<typeof SongbookManagePageView>;

export const OwnerDetails: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByRole("button", { name: "Editar" })).toBeVisible();
    // Duplicar, Editar, Publicar/Despublicar, in that order; no Enviar partitura.
    const actions = canvas.getByRole("button", { name: "Editar" }).parentElement!;
    await expect([...actions.querySelectorAll("button")].map((b) => b.textContent)).toEqual(["Duplicar", "Editar", "Despublicar v2"]);
    await expect(canvas.queryByRole("link", { name: "Enviar partitura" })).toBeNull();
    await expect(canvas.getByRole("link", { name: "Versão publicada: v2" })).toBeVisible();
  },
};
const renameSongbook = fn(() => Promise.resolve());
const renameField = (canvasElement: HTMLElement) =>
  within(canvasElement).findByRole("textbox", { name: "Nome do caderninho" });
export const OwnerRename: Story = {
  args: { services: { ...services, generateSongbookPdfs: generate, renameSongbook } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    renameSongbook.mockClear();
    await userEvent.click(await canvas.findByRole("button", { name: "Renomear caderninho" }));
    await expect(await renameField(canvasElement)).toHaveValue(songbook.title);
    // A change event rather than typing: user-event's keystrokes don't
    // reach this field's onChange in the story.
    await fireEvent.change(await renameField(canvasElement), { target: { value: "  Carnaval BH 2026 " } });
    const form = within((await renameField(canvasElement)).closest("form")!);
    await userEvent.click(form.getByRole("button", { name: "Salvar" }));
    // The title only, trimmed; the id (and so the slug) stays.
    await waitFor(() => expect(renameSongbook).toHaveBeenCalledWith(songbook.id, "Carnaval BH 2026"));
    await waitFor(() => expect(canvas.queryByRole("textbox", { name: "Nome do caderninho" })).toBeNull());
  },
};
export const RenameCancelAndEmpty: Story = {
  args: { services: { ...services, generateSongbookPdfs: generate, renameSongbook } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    renameSongbook.mockClear();
    await userEvent.click(await canvas.findByRole("button", { name: "Renomear caderninho" }));
    await fireEvent.change(await renameField(canvasElement), { target: { value: "   " } });
    const form = within((await renameField(canvasElement)).closest("form")!);
    await userEvent.click(form.getByRole("button", { name: "Salvar" }));
    await expect(form.getByRole("alert")).toHaveTextContent("O nome não pode ficar vazio.");
    await fireEvent.keyDown(await renameField(canvasElement), { key: "Escape" });
    await expect(await canvas.findByRole("heading", { name: songbook.title })).toBeVisible();
    await expect(canvas.queryByRole("textbox", { name: "Nome do caderninho" })).toBeNull();
    await expect(renameSongbook).not.toHaveBeenCalled();
  },
};
export const Sections: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const section = await canvas.findByRole("button", { name: /Sambas.*1 música/ });
    await expect(section).toHaveAttribute("aria-expanded", "true");
    await expect(canvas.getByRole("link", { name: score.title })).toBeVisible();
    await expect(await canvas.findByText("1 comentário", { selector: "strong" })).toBeVisible();

    section.focus();
    await userEvent.keyboard("{Enter}");
    await expect(section).toHaveAttribute("aria-expanded", "false");
    await expect(section).toHaveFocus();
    await expect(section).toHaveAccessibleName(/1 comentário/);
    await expect(canvas.queryByRole("link", { name: score.title })).toBeNull();
    await userEvent.keyboard("{Enter}");
    await expect(section).toHaveAttribute("aria-expanded", "true");
    await expect(canvas.getByRole("link", { name: score.title })).toBeVisible();
  },
};
export const DirectEdit: Story = {
  parameters: { route: "/bloco-exemplo/carnaval/editar" },
  play: async ({ canvasElement }) => {
    // The toolbar's save button opens "Salvar versão" with the note.
    await userEvent.click(await within(canvasElement).findByRole("button", { name: "Salvar versão" }));
    const dialog = within(await screen.findByRole("dialog"));
    // Once it has faded in.
    await waitFor(() =>
      expect(dialog.getByRole("textbox", { name: "O que mudou nesta versão? (opcional)" })).toBeVisible());
    await expect(dialog.getByRole("button", { name: "Salvar versão" })).toBeEnabled();
  },
};
export const PrintSettings: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    // On the page itself, above Histórico (037).
    const section = await canvas.findByRole("region", { name: "Configurações de PDF e impressão" });
    const history = await canvas.findByRole("heading", { name: "Histórico" });
    await expect(section.compareDocumentPosition(history) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    await expect(within(section).getByRole("button", { name: "Salvar" })).toBeDisabled();
  },
};
export const EditorSendScore: Story = {
  parameters: { route: "/bloco-exemplo/carnaval/editar" },
  args: { browserUpload: true },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    // Beside Cancelar; the send adds the score to this songbook's end.
    const link = await canvas.findByRole("link", { name: "Enviar partitura" });
    await expect(link.nextElementSibling).toBe(canvas.getByRole("button", { name: "Cancelar" }));
    await expect(link).toHaveAttribute("href", `/bloco-exemplo/enviar?${new URLSearchParams({ caderninho: songbook.id }).toString()}`);
    // With changes not saved, it asks before leaving.
    await userEvent.click(await canvas.findByRole("button", { name: "Adicionar Marchinha do bloco" }));
    await userEvent.click(link);
    const dialog = within(await screen.findByRole("dialog", { name: "Enviar partitura" }));
    // Once it has faded in.
    await waitFor(() => expect(dialog.getByText(/mudanças não salvas/)).toBeVisible());
    await userEvent.click(dialog.getByRole("button", { name: "Continuar editando" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  },
};
export const EditorNoSendWithoutFlag: Story = {
  parameters: { route: "/bloco-exemplo/carnaval/editar" },
  args: { browserUpload: false },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await canvas.findByRole("button", { name: "Salvar versão" });
    // Print settings live in Gerenciar; no links while editing.
    await expect(canvas.queryByRole("region", { name: "Configurações de PDF e impressão" })).toBeNull();
    await expect(canvas.queryByRole("link", { name: /Prévia da/ })).toBeNull();
    await expect(canvas.queryByRole("link", { name: "Enviar partitura" })).toBeNull();
  },
};
export const EditorRoleNoPrintSettings: Story = {
  // Editors may open ?editar but get the details page, without print settings.
  args: { role: "editor" },
  parameters: { route: "/bloco-exemplo/carnaval/editar" },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByRole("link", { name: "Prévia da v2" })).toBeVisible();
    await expect(canvas.queryByRole("region", { name: "Configurações de PDF e impressão" })).toBeNull();
  },
};
export const AccessDenied: Story = {
  args: { currentUser: null, role: undefined },
};
export const ReviewerDetails: Story = {
  args: { role: "reviewer" },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    // Reviewers may neither duplicate, edit nor publish.
    await expect(await canvas.findByRole("heading", { name: songbook.title })).toBeVisible();
    await expect(canvas.queryByRole("button", { name: /Duplicar/ })).toBeNull();
    await expect(canvas.queryByRole("button", { name: "Editar" })).toBeNull();
    await expect(canvas.queryByRole("button", { name: /Publicar|Despublicar/ })).toBeNull();
    await expect(canvas.queryByRole("button", { name: "Renomear caderninho" })).toBeNull();
  },
};
export const Loading: Story = { args: { role: "loading" } };
export const NotFound: Story = {
  args: {
    services: {
      ...services,
      generateSongbookPdfs: generate,
      getSongbook: () => Promise.resolve(null),
    },
  },
};
const draft = {
  ...services,
  getSongbook: () => Promise.resolve({ ...songbook, isPublished: false }),
  generateSongbookPdfs: generate,
};

export const Unpublished: Story = { args: { services: draft } };

const newerDraft = {
  ...draft,
  getSongbook: () => Promise.resolve({
    ...songbook,
    publication: { revisionId: "book-revision-1", revisionNumber: 1, urls: { flauta: "https://example.com/v1.pdf" } },
  }),
};

export const NewerDraft: Story = {
  args: { services: newerDraft },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByRole("link", { name: "Versão publicada: v1" }))
      .toHaveAttribute("href", "/bloco-exemplo/carnaval");
    await expect(canvas.getByRole("link", { name: "Prévia da v2" }))
      .toHaveAttribute("href", "/bloco-exemplo/carnaval?versao=book-revision-2");
    await expect(canvas.getByRole("button", { name: "Publicar v2" })).toBeVisible();
    await expect(canvas.getByRole("button", { name: "Despublicar v1" })).toBeVisible();
    await expect(await canvas.findByRole("link", { name: /v1 Publicada/ })).toBeVisible();
    await expect(canvas.getByRole("link", { name: /v2 Mais recente/ })).toBeVisible();
  },
};

export const UnpublishPrevious: Story = {
  args: { services: { ...newerDraft, unpublishSongbook: fn() } },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByRole("button", { name: "Despublicar v1" }));
    const dialog = within(await screen.findByRole("dialog", { name: "Despublicar v1?" }));
    await expect(args.services.unpublishSongbook).not.toHaveBeenCalled();
    await userEvent.click(dialog.getByRole("button", { name: "Despublicar v1" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await expect(args.services.unpublishSongbook).toHaveBeenCalledOnce();
    await expect(canvas.getByText("não publicado")).toBeVisible();
    await expect(canvas.getByRole("button", { name: "Publicar v2" })).toBeVisible();
    await expect(canvas.queryByRole("link", { name: /Versão publicada/ })).toBeNull();
  },
};

// Admins publish, unpublish and rename like the owner, but never delete (task 035).
export const AdminPublishAndRename: Story = {
  args: { role: "admin", services: { ...newerDraft, unpublishSongbook: fn() } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByRole("button", { name: "Publicar v2" })).toBeVisible();
    await expect(canvas.getByRole("button", { name: "Despublicar v1" })).toBeVisible();
    await expect(canvas.getByRole("button", { name: "Renomear caderninho" })).toBeVisible();
    await expect(canvas.queryByRole("button", { name: "Excluir caderninho" })).toBeNull();
  },
};
export const EditorNoPublish: Story = {
  args: { role: "editor", services: newerDraft },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByRole("link", { name: "Versão publicada: v1" })).toBeVisible();
    await expect(canvas.queryByRole("button", { name: "Publicar v2" })).toBeNull();
    await expect(canvas.queryByRole("button", { name: "Despublicar v1" })).toBeNull();
    await expect(canvas.queryByRole("button", { name: "Renomear caderninho" })).toBeNull();
  },
};

async function confirmPublication(canvasElement: HTMLElement) {
  await userEvent.click(await within(canvasElement).findByRole("button", { name: "Publicar v2" }));
  const dialog = within(await screen.findByRole("dialog", { name: "Publicar v2?" }));
  await userEvent.click(dialog.getByRole("button", { name: "Publicar v2" }));
}

export const PublishConfirmation: Story = {
  args: { services: { ...newerDraft, generateSongbookPdfs: fn(generate) } },
  play: async ({ args, canvasElement }) => {
    const button = await within(canvasElement).findByRole("button", { name: "Publicar v2" });
    await userEvent.click(button);
    const dialog = within(await screen.findByRole("dialog", { name: "Publicar v2?" }));
    await expect(dialog.getByText(/substituir a v1/)).toBeInTheDocument();
    await userEvent.click(dialog.getByRole("button", { name: "Cancelar" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await expect(args.services.generateSongbookPdfs).not.toHaveBeenCalled();
    await userEvent.click(button);
    await waitFor(() => expect(screen.getByRole("dialog", { name: "Publicar v2?" })).toBeVisible());
  },
};

export const PublishGenerating: Story = {
  args: { services: { ...draft, generateSongbookPdfs: ({ onStart }) => {
    onStart?.("flauta");
    return new Promise<void>(() => undefined);
  } } },
  play: async ({ canvasElement }) => {
    await confirmPublication(canvasElement);
    await waitFor(() => expect(screen.getByText("Gerando PDF…")).toBeVisible());
  },
};

export const PublishUploading: Story = {
  args: { services: { ...draft, uploadSongbookPdf: (_book, _id, _instrument, _pdf, progress) => {
    progress(62);
    return new Promise<string>(() => undefined);
  } } },
  play: async ({ canvasElement }) => {
    await confirmPublication(canvasElement);
    await userEvent.keyboard("{Escape}");
    await expect(await screen.findByRole("progressbar")).toHaveValue(62);
    await expect(within(screen.getByRole("dialog")).queryByRole("button", { name: "Publicar v2" })).toBeNull();
  },
};

const uploadPdf = fn(services.uploadSongbookPdf);
export const PublishRetry: Story = {
  args: { services: { ...newerDraft, uploadSongbookPdf: uploadPdf, finishSongbookPublication: fn() } },
  play: async ({ canvasElement, args }) => {
    uploadPdf.mockRejectedValueOnce(new Error("Upload failed"));
    await confirmPublication(canvasElement);
    await expect(await screen.findByRole("alert")).toHaveTextContent("Não foi possível publicar");
    await expect(args.services.finishSongbookPublication).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Tentar novamente" }));
    const dialog = within(await screen.findByRole("dialog", { name: "v2 publicada" }));
    await expect(dialog.getByRole("link", { name: "Abrir caderninho" })).toHaveAttribute("href", "/bloco-exemplo/carnaval");
    await expect(dialog.getByRole("link", { name: "Flauta" })).toHaveAttribute("href", "https://example.com/flauta.pdf");
    await expect(args.services.finishSongbookPublication).toHaveBeenCalledOnce();
    await expect(within(canvasElement).getByText("Versão publicada: v2")).toBeInTheDocument();
    await expect(within(canvasElement).queryByText("Publicar v2")).toBeNull();
  },
};

export const OlderRevision: Story = {
  args: {
    services: {
      ...services,
      generateSongbookPdfs: generate,
      getSongbookRevision: () =>
        Promise.resolve({
          ...bookRevision,
          id: "book-revision-1",
          revisionNumber: 1,
        }),
    },
  },
};
export const Empty: Story = {
  args: {
    services: {
      ...services,
      generateSongbookPdfs: generate,
      getSongbookRevision: () =>
        Promise.resolve({ ...bookRevision, entries: [], pins: {} }),
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByText("Nenhuma música neste caderninho.")).toBeVisible();
  },
};
export const Editor: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      await canvas.findByRole("button", { name: "Editar" }),
    );
    await waitFor(async () => {
      await expect(
        await canvas.findByRole("button", { name: "Salvar versão" }),
      ).toBeVisible();
    });
  },
};

// The fixture score pinned at v2 while v3 exists.
const saveRepin = fn(() => Promise.resolve("book-revision-3"));
const newerServices = {
  ...services,
  generateSongbookPdfs: generate,
  loadPinnedScores: () =>
    Promise.resolve(
      new Map([
        [
          score.id,
          { score, deleted: false, latestRevisionId: "revision-3" },
        ],
      ]),
    ),
  getScoreRevision: () =>
    Promise.resolve({
      ...revisionDoc,
      id: "revision-3",
      revisionNumber: 3,
      notes: "Corrige a introdução",
    }),
  createSongbookRevision: saveRepin,
};
const newVersionsDialog = async () => {
  const element = await screen.findByRole("dialog", { name: "Partituras com nova versão" });
  await waitFor(() => expect(element).toBeVisible());
  return within(element);
};
export const NewerScoreRevision: Story = {
  args: { services: newerServices },
  play: async ({ canvasElement }) => {
    saveRepin.mockClear();
    const canvas = within(canvasElement);
    await expect(await canvas.findByRole("link", { name: score.title })).toBeVisible();
    // Neither a one-click update for all nor per row.
    await expect(canvas.queryByRole("button", { name: /Atualizar todas/ })).toBeNull();
    await expect(canvas.queryByRole("button", { name: "atualizar" })).toBeNull();
    await userEvent.click(canvas.getByRole("button", { name: "Novas versões (1)" }));
    const dialog = await newVersionsDialog();
    const box = await dialog.findByRole("checkbox", { name: new RegExp(score.title) });
    await expect(box).not.toBeChecked();
    await expect(
      dialog.getByRole("link", { name: `${score.title}: versão mais recente, v3 (abre em outra aba)` }),
    ).toHaveAttribute("href", `/partituras/${score.id}/versoes/revision-3`);
    await expect(saveRepin).not.toHaveBeenCalled();
  },
};
export const NewerScoreRevisionSave: Story = {
  args: { services: newerServices },
  play: async ({ canvasElement }) => {
    saveRepin.mockClear();
    await userEvent.click(
      await within(canvasElement).findByRole("button", { name: "Novas versões (1)" }),
    );
    const dialog = await newVersionsDialog();
    await userEvent.click(await dialog.findByRole("checkbox", { name: new RegExp(score.title) }));
    await userEvent.click(dialog.getByRole("button", { name: "Atualizar 1" }));
    await waitFor(() => expect(saveRepin).toHaveBeenCalledTimes(1));
    const [, content, meta] = saveRepin.mock.calls[0] as unknown as [
      string,
      { pins: Record<string, string> },
      { note: string },
    ];
    await expect(content.pins[score.id]).toBe("revision-3");
    await expect(meta.note).toBe(`atualiza: ${score.title}`);
    await expect(await dialog.findByText(/Caderninho salvo como versão #2/)).toBeVisible();
  },
};
// Saved, but reading the new version back fails: still a success, never
// "nothing changed", which would invite saving a duplicate.
export const NewerScoreRevisionSavedReadFails: Story = {
  args: {
    services: {
      ...newerServices,
      getSongbookRevision: (_id: string, revisionId: string) =>
        revisionId === "book-revision-3"
          ? Promise.reject(new Error("offline"))
          : Promise.resolve(bookRevision),
    },
  },
  play: async ({ canvasElement }) => {
    saveRepin.mockClear();
    await userEvent.click(
      await within(canvasElement).findByRole("button", { name: "Novas versões (1)" }),
    );
    const dialog = await newVersionsDialog();
    await userEvent.click(await dialog.findByRole("checkbox", { name: new RegExp(score.title) }));
    await userEvent.click(dialog.getByRole("button", { name: "Atualizar 1" }));
    await expect(await dialog.findByText(/Caderninho salvo como versão #3/)).toBeVisible();
    await expect(dialog.queryByText(/Nada foi alterado/)).toBeNull();
    await expect(saveRepin).toHaveBeenCalledTimes(1);
  },
};
export const NewerScoreRevisionBadge: Story = {
  args: { services: newerServices },
  play: async ({ canvasElement }) => {
    await userEvent.click(
      await within(canvasElement).findByRole("button", {
        name: `nova versão de ${score.title}: comparar e atualizar`,
      }),
    );
    const dialog = await newVersionsDialog();
    const box = await dialog.findByRole("checkbox", { name: new RegExp(score.title) });
    await waitFor(() => expect(box).toHaveFocus());
    await expect(box).not.toBeChecked();
  },
};
export const NewerScoreRevisionReviewer: Story = {
  // Reviewers see the badge as a link to the score, without the modal.
  args: { services: newerServices, role: "reviewer" },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const badge = await canvas.findByRole("link", { name: "nova versão" });
    await expect(canvas.queryByRole("button", { name: /Novas versões/ })).toBeNull();
    await expect(badge).toHaveAttribute(
      "href",
      `/partituras/${score.id}`,
    );
  },
};
export const DeletedScore: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByText("Partituras riscadas foram removidas do acervo.")).toBeVisible();
    await expect(canvas.getByText(score.title).tagName).toBe("S");
    await expect(canvas.queryByRole("link", { name: score.title })).toBeNull();
  },
  args: {
    services: {
      ...services,
      generateSongbookPdfs: generate,
      loadPinnedScores: () =>
        Promise.resolve(
          new Map([
            [
              score.id,
              {
                score,
                deleted: true,
                latestRevisionId: score.latestRevision.id,
              },
            ],
          ]),
        ),
    },
  },
};

export const EditorAddScore: Story = {
  play: async (context) => {
    await Editor.play!(context);
    const canvas = within(context.canvasElement);
    await userEvent.click(
      await canvas.findByRole("button", {
        name: "Adicionar Marchinha do bloco",
      }),
    );
    await waitFor(async () => {
      await expect(
        await canvas.findByRole("button", {
          name: "Remover Marchinha do bloco",
        }),
      ).toBeVisible();
    });
  },
};

// Saving a new version from the editor keeps the songbook's covers: they
// belong to each version, and used to be left behind.
const coveredRevision = {
  ...bookRevision,
  covers: { trompete: { path: "capas/trompete.png", url: "#capa-trompete" } },
};
const saveRevision = fn(() => Promise.resolve("book-revision-3"));
export const EditorSaveKeepsCovers: Story = {
  parameters: { route: "/bloco-exemplo/carnaval/editar" },
  args: {
    services: {
      ...services,
      generateSongbookPdfs: generate,
      getSongbookRevision: () => Promise.resolve(coveredRevision),
      createSongbookRevision: saveRevision,
    },
  },
  play: async ({ canvasElement }) => {
    saveRevision.mockClear();
    await userEvent.click(await within(canvasElement).findByRole("button", { name: "Salvar versão" }));
    const dialog = within(await screen.findByRole("dialog"));
    await userEvent.click(dialog.getByRole("button", { name: "Salvar versão" }));
    await waitFor(() => expect(saveRevision).toHaveBeenCalled());
    // Its second argument is the new version's content.
    const [, content] = saveRevision.mock.calls[0] as unknown[];
    await expect(content).toMatchObject({ covers: coveredRevision.covers });
  },
};

// More scores than one page of Partituras (10): the editor shows Montar's
// pages; moving to the second shows the rest.
const manyScores: (typeof availableScoreDoc)[] = Array.from({ length: 12 }, (_, i) => ({
  ...availableScoreDoc,
  id: `fixture-score-many-${i + 1}`,
  // Zero-padded, so sorting by title keeps 11 and 12 on the second page.
  title: `Música ${String(i + 1).padStart(2, "0")}`,
  cachedMetadata: availableScoreDoc.cachedMetadata && {
    ...availableScoreDoc.cachedMetadata,
    title: `Música ${String(i + 1).padStart(2, "0")}`,
  },
}));
export const EditorPagedScores: Story = {
  parameters: { route: "/bloco-exemplo/carnaval/editar" },
  args: {
    services: {
      ...services,
      generateSongbookPdfs: generate,
      getAllScores: () => Promise.resolve(manyScores),
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByText("Música 01")).toBeVisible();
    await expect(canvas.queryByText("Música 11")).not.toBeInTheDocument();
    await userEvent.click(canvas.getByText("Next"));
    await expect(await canvas.findByText("Música 11")).toBeVisible();
  },
};

const labelScores = pinnedVersionItems.flatMap((item) =>
  item.type === "score" ? [item] : [],
);
const longComposer = "Ary Barroso e a Orquestra Popular do Alto do Cruzeiro";
const labelServices = {
  ...services,
  generateSongbookPdfs: generate,
  countComments: (scoreId: string) => Promise.resolve(scoreId === "label-score-1" ? 0 : 1),
  loadPinnedScores: () =>
    Promise.resolve(
      new Map(
        labelScores.map((item) => [
          item.score.id,
          {
            score: item.score.id === "label-score-0" ? { ...item.score, composer: longComposer } : item.score,
            deleted: !!item.deleted,
            latestRevisionId: item.latestRevisionId!,
          },
        ]),
      ),
    ),
  getSongbookRevision: () =>
    Promise.resolve({
      ...bookRevision,
      entries: labelScores.map((item, order) => ({
        type: "score" as const,
        scoreId: item.score.id,
        order,
        index: item.index,
      })),
      pins: Object.fromEntries(
        labelScores.map((item) => [item.score.id, item.score.latestRevision.id]),
      ),
    }),
};
export const PinnedVersionLabels: Story = {
  args: { services: labelServices },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByText("v3")).toBeVisible();
    await expect(canvas.getByText("bloco-vizinho/v2")).toBeVisible();
    await expect(canvas.getByText("projeto-externo/v4")).toBeVisible();
    await expect(canvas.getByText("v1")).toBeVisible();
    await expect(canvas.getByText("Carinhoso").tagName).toBe("S");
    await expect(canvas.queryByText("bloco-exemplo/v3")).toBeNull();
    await expect(canvas.queryByText("bloco-vizinho/v5")).toBeNull();
    await expect(await canvas.findByText("2 comentários")).toBeVisible();
    await expect(canvas.getByText("0 comentários")).toBeInTheDocument();
    await expect(canvas.getByText(longComposer)).toHaveAttribute("title", longComposer);
  },
};

const olderPin = { ...score.latestRevision, id: "revision-1", revisionNumber: 1 };
const olderBookWithPin = {
  ...bookRevision, id: "book-revision-1", revisionNumber: 1, pins: { [score.id]: olderPin.id },
};
const countHistory = fn((_scoreId: string, revisionId: string) =>
  Promise.resolve(revisionId === olderPin.id ? 4 : 1));
export const PinnedCommentsInHistory: Story = {
  args: {
    services: {
      ...services,
      generateSongbookPdfs: generate,
      getSongbookRevisions: () => Promise.resolve([bookRevision, olderBookWithPin]),
      getSongbookRevision: (_id, revisionId) =>
        Promise.resolve(revisionId === olderBookWithPin.id ? olderBookWithPin : bookRevision),
      loadPinnedScores: ({ pins }) => Promise.resolve(new Map([
        [score.id, {
          score: pins[score.id] === olderPin.id ? { ...score, latestRevision: olderPin } : score,
          deleted: false,
          latestRevisionId: score.latestRevision.id,
        }],
      ])),
      countComments: countHistory,
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByText("1 comentário", { selector: "strong" })).toBeVisible();
    await userEvent.click(await canvas.findByRole("link", { name: /^v1 ·/ }));
    await expect(await canvas.findByText("4 comentários", { selector: "strong" })).toBeVisible();
    await expect(countHistory).toHaveBeenCalledWith(score.id, olderPin.id);
    await expect(canvas.getByText("v1", { selector: ".songbook-contents-version" })).toBeVisible();
    await expect(canvas.queryByText("1 comentário", { selector: "strong" })).toBeNull();
  },
};

export const PinnedCommentsLoading: Story = {
  args: { services: { ...services, generateSongbookPdfs: generate, countComments: pending<number> } },
  play: async ({ canvasElement }) => {
    const contents = within(await within(canvasElement).findByRole("region", { name: "Músicas do caderninho" }));
    await expect(contents.getByRole("link", { name: score.title })).toBeVisible();
    await expect(contents.getByRole("status")).toHaveTextContent("Carregando contagem de comentários");
    await expect(contents.queryByText("0 comentários")).toBeNull();
  },
};

export const PinnedCommentsUnavailable: Story = {
  args: {
    services: {
      ...labelServices,
      countComments: (scoreId) => {
        if (scoreId === "label-score-1") {
          return Promise.reject(Object.assign(new Error("Not allowed"), { code: "permission-denied" }));
        }
        if (scoreId === "label-score-3") {
          return Promise.reject(new Error("Offline"));
        }
        return Promise.resolve(7);
      },
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByText("Total de comentários indisponível")).toBeVisible();
    await expect(canvas.getByText("Sem acesso")).toBeVisible();
    await expect(canvas.getByText("7 comentários")).toBeInTheDocument();
    await expect(canvas.getByText(/Não foi possível carregar a contagem/)).toBeVisible();
  },
};
export const EditorPinnedVersionLabels: Story = {
  args: { services: labelServices },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByRole("button", { name: "Editar" }));
    // The editor's cards show the arrangement, as on Montar, not the pinned
    // version (the songbook's details list it).
    await expect(await canvas.findByText("Ary Barroso", { exact: false })).toBeVisible();
    await expect(canvas.queryByText(/bloco-vizinho\/v2/)).toBeNull();
    await expect(canvas.queryByText("v3")).toBeNull();
  },
};

// A converted songbook (029): its pinned trumpet is a position conversion.
const convertedRevision = {
  ...revisionDoc,
  positionConversion: { songbookId: songbook.id, baseRevisionId: "book-revision-1", sourceRevisionId: "revision-1" },
  parts: [{ ...revisionDoc.parts[0], name: "Trompete", instrument: "trompete pirata" as const }],
};
const reconvert = fn(() => Promise.resolve({ revisionId: "book-revision-3", converted: [score.title], outsideBase: [] }));
const convertedServices = {
  ...services,
  generateSongbookPdfs: generate,
  getScoreRevision: () => Promise.resolve(convertedRevision),
  loadPinnedScores: () => Promise.resolve(new Map([[score.id, {
    score: { ...score, latestRevision: toScoreRevisionViewModel(convertedRevision) }, deleted: false, latestRevisionId: convertedRevision.id,
  }]])),
  getSongbookRevision: () => Promise.resolve({ ...bookRevision, fingeringBaseRevisionId: "book-revision-1" }),
  convertSongbook: reconvert,
};

/** Administrators reopen the banner from the badge to convert every song again. */
export const PirataReconvert: Story = {
  args: { services: convertedServices, browserUpload: true },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const badge = await canvas.findByRole("button", { name: /pirata novo/ });
    await expect(badge).toHaveAttribute("aria-expanded", "false");
    await userEvent.click(badge);
    await expect(badge).toHaveAttribute("aria-expanded", "true");
    await userEvent.click(canvas.getByRole("button", { name: "Reconverter a música" }));
    await expect(reconvert).toHaveBeenCalledWith(expect.anything(), user, expect.objectContaining({ redo: true }));
    await userEvent.click(await canvas.findByRole("button", { name: "Ver versão #3" }));
    await expect(canvas.queryByRole("region", { name: "Pirata novo" })).toBeNull();
  },
};

/** Editors only see the mark. */
export const PirataConvertedEditor: Story = {
  args: { services: convertedServices, browserUpload: true, role: "editor" },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByText(/pirata novo/)).toBeVisible();
    await expect(canvas.queryByRole("button", { name: /pirata novo/ })).toBeNull();
  },
};
