import { pinnedVersionItems } from "../../../../../.storybook/fixtures/components";
import type { Meta, StoryObj } from "@storybook/react";
import { expect, within } from "@storybook/test";
import { SongbookReader } from "../../../components/songbooks/reader/SongbookReader";
import { SongbookPageView } from "./SongbookPageView";
import {
  bookRevision,
  generate,
  services,
  songbook,
  songbookComponents,
} from "../../../../../.storybook/fixtures/screens";
const meta = {
  title: "Screens/SongbookPage",
  component: SongbookPageView,
  parameters: {
    route: "/bloco-exemplo/carnaval",
    routePath: "/:slug/:songbookSlug",
  },
  args: {
    services: { ...services, generateSongbookPdfs: generate },
    components: songbookComponents,
  },
} satisfies Meta<typeof SongbookPageView>;
export default meta;
type Story = StoryObj<typeof SongbookPageView>;

const pdfPublication = {
  revisionId: bookRevision.id,
  revisionNumber: 2,
  urls: { flauta: "https://example.com/flauta.pdf" },
};
export const Published: Story = {
  args: {
    services: {
      ...services,
      generateSongbookPdfs: generate,
      getSongbook: () => Promise.resolve({ ...songbook, publication: pdfPublication }),
    },
    components: { SongbookReader },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const pdf = await canvas.findByRole("link", { name: "Baixar PDF de Flauta" });
    await expect(pdf).toHaveAttribute("href", pdfPublication.urls.flauta);
    await expect(canvas.queryByRole("button", { name: /Baixar PDF/ })).toBeNull();
  },
};
// For reading only, whoever is looking.
const expectNoActions = async (canvasElement: HTMLElement) => {
  const canvas = within(canvasElement);
  await expect(await canvas.findByRole("heading", { name: songbook.title })).toBeVisible();
  await expect(canvas.queryByText(/^(Editar|Gerenciar|Duplicar|Trocar versões)$/)).toBeNull();
};
export const Admin: Story = {
  args: { role: "admin", components: { SongbookReader } },
  play: async ({ canvasElement }) => {
    await expectNoActions(canvasElement);
    await expect(within(canvasElement).getByRole("link", { name: "Meus projetos" })).toBeVisible();
  },
};
export const Visitor: Story = {
  args: { role: undefined, components: { SongbookReader } },
  play: async ({ canvasElement }) => {
    await expectNoActions(canvasElement);
    // Legacy publications without stored PDFs still print.
    await expect(within(canvasElement).getByRole("button", { name: /Baixar PDF/ })).toBeVisible();
    // Not one of their projects.
    await expect(within(canvasElement).queryByRole("link", { name: "Meus projetos" })).toBeNull();
  },
};
export const NotFound: Story = {
  args: {
    services: {
      ...services,
      generateSongbookPdfs: generate,
      getSongbook: () => Promise.resolve(null),
    },
  },
};
const unpublishedServices = {
  ...services,
  generateSongbookPdfs: generate,
  getSongbook: () => Promise.resolve({ ...songbook, isPublished: false, publication: pdfPublication }),
};
// Hidden from visitors.
export const Unpublished: Story = {
  args: { services: unpublishedServices },
  play: async ({ canvasElement }) => {
    await expect(await within(canvasElement).findByText("Caderninho não encontrado.")).toBeVisible();
  },
};
// Members can preview a version even after unpublishing.
export const MemberUnpublished: Story = {
  args: { role: "reviewer", services: unpublishedServices, components: { SongbookReader } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByRole("heading", { name: songbook.title })).toBeVisible();
    await expect(canvas.getByText("não publicado")).toBeVisible();
    await expect(canvas.getByRole("link", { name: /Baixar PDF/ })).toHaveAttribute("href", pdfPublication.urls.flauta);
  },
};
export const MemberOldVersion: Story = {
  args: {
    role: "reviewer",
    services: {
      ...unpublishedServices,
      getSongbookRevision: (_songbookId: string, revisionId: string) =>
        Promise.resolve({ ...bookRevision, id: revisionId }),
    },
    components: { SongbookReader },
  },
  parameters: { route: "/bloco-exemplo/carnaval?versao=book-revision-1" },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByRole("heading", { name: songbook.title })).toBeVisible();
    await expect(canvas.getByText("versão antiga")).toBeVisible();
    await expect(canvas.getByRole("button", { name: /Baixar PDF/ })).toBeVisible();
  },
};
const separateVersions = {
  ...services,
  generateSongbookPdfs: generate,
  getSongbook: () => Promise.resolve({ ...songbook, currentRevisionId: "draft-3", publication: pdfPublication }),
  getSongbookRevision: (_id: string, id: string) =>
    Promise.resolve(id === bookRevision.id ? bookRevision : { ...bookRevision, id, revisionNumber: 3 }),
};

// ?versao= is for members only: visitors read the published version.
export const VisitorIgnoresVersion: Story = {
  args: { role: undefined, services: separateVersions, components: { SongbookReader } },
  parameters: { route: "/bloco-exemplo/carnaval?versao=draft-3" },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByRole("heading", { name: songbook.title })).toBeVisible();
    await expect(canvas.queryByText("versão antiga")).toBeNull();
    await expect(canvas.getByRole("link", { name: /Baixar PDF/ })).toHaveAttribute("href", pdfPublication.urls.flauta);
  },
};
export const MemberPublicLink: Story = {
  args: { role: "owner", services: separateVersions, components: { SongbookReader } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByRole("link", { name: /Baixar PDF/ })).toHaveAttribute("href", pdfPublication.urls.flauta);
    await expect(canvas.queryByText("versão antiga")).toBeNull();
  },
};
export const MemberDraftPreview: Story = {
  args: { role: "owner", services: separateVersions, components: { SongbookReader } },
  parameters: { route: "/bloco-exemplo/carnaval?versao=draft-3" },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByText("prévia da v3")).toBeVisible();
    await expect(canvas.getByRole("button", { name: /Baixar PDF/ })).toBeVisible();
  },
};

const labelScores = pinnedVersionItems.flatMap((item) =>
  item.type === "score" ? [item] : [],
);
export const NoVersionLabels: Story = {
  args: {
    services: {
      ...services,
      generateSongbookPdfs: generate,
      loadPinnedScores: () =>
        Promise.resolve(
          new Map(
            labelScores.map((item) => [
              item.score.id,
              {
                score: item.score,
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
            labelScores.map((item) => [
              item.score.id,
              item.score.latestRevision.id,
            ]),
          ),
        }),
    },
    components: { SongbookReader },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByText("Ary Barroso")).toBeVisible();
    await expect(canvas.getByText("Chiquinha Gonzaga")).toBeVisible();
    await expect(canvas.queryByText(/(^|\/)v\d+/)).toBeNull();
  },
};
