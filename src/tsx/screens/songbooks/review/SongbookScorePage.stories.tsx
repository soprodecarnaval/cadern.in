import type { Meta, StoryObj } from "@storybook/react";
import { expect, fn, userEvent, waitFor, within } from "@storybook/test";
import { Timestamp } from "firebase/firestore";
import type { ComponentProps } from "react";
import type { ScoreReviewRequests } from "../../../components/review/ScoreReviewRequests";
import { ReviewCommentsPanelView } from "../../../components/review/ReviewCommentsPanelView";
import { SongbookScorePageView } from "./SongbookScorePageView";
import {
  bookRevision,
  comment,
  pending,
  project,
  revisionDoc,
  scoreDoc,
  scoreComponents,
  services,
  songbook,
  user,
} from "../../../../../.storybook/fixtures/screens";

// The connected list reads Firestore; this shows what the page asks of it.
function ReviewRequests({ projectId, revisionId, admin }: ComponentProps<typeof ScoreReviewRequests>) {
  return (
    <section className="mb-4" aria-label="Solicitações de revisão">
      <h3 className="h5">Solicitações de revisão</h3>
      <p>{projectId} · {revisionId} · {admin ? "admin" : "membro"}</p>
    </section>
  );
}

const components = {
  ScoreDisplay: scoreComponents.ScoreDisplay,
  ReviewCommentsPanel: ReviewCommentsPanelView,
  ScoreReviewRequests: ReviewRequests,
  ScoreMetadataEditor: scoreComponents.ScoreMetadataEditor,
};

const meta = {
  title: "Screens/SongbookScorePage",
  component: SongbookScorePageView,
  parameters: {
    route: "/bloco-exemplo/carnaval/gerenciar/partituras/fixture-score",
    routePath: "/:slug/:songbookSlug/gerenciar/partituras/:scoreId",
  },
  args: {
    services,
    currentUser: user,
    role: "owner",
    components,
  },
} satisfies Meta<typeof SongbookScorePageView>;
export default meta;
type Story = StoryObj<typeof SongbookScorePageView>;

export const OwnProject: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect((await canvas.findAllByText(scoreDoc.title)).length).toBeGreaterThan(0);
    await expect(canvas.getAllByText(songbook.title).length).toBeGreaterThan(0);
    await expect(
      await canvas.findByText(comment.body),
    ).toBeVisible();
    await expect(canvas.queryByText("de outro projeto")).toBeNull();
    await expect(canvas.getByRole("link", { name: "Baixar .mscz" })).toBeVisible();
    await expect(canvas.queryByRole("link", { name: "Baixar MusicXML" })).toBeNull();
  },
};

const pinned = {
  ...revisionDoc,
  parts: [
    ...revisionDoc.parts,
    {
      name: "Trompete",
      instrument: "trompete" as const,
      svg: [{
        path: "fixture-trompete.svg",
        url: `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="400" height="180"><rect width="400" height="180" fill="white"/><text x="20" y="80">Partitura de exemplo — Trompete</text></svg>')}`,
      }],
      midi: revisionDoc.midi,
    },
  ],
};
const latest = {
  ...pinned,
  id: "revision-3",
  revisionNumber: 3,
  uploadedAt: Timestamp.fromDate(new Date("2026-02-08T12:00:00Z")),
  uploadedBy: "reviewer",
  kind: "reformat" as const,
};
const first = {
  ...revisionDoc,
  id: "revision-1",
  revisionNumber: 1,
  uploadedAt: Timestamp.fromDate(new Date("2026-01-25T12:00:00Z")),
};

export const VersionHistory: Story = {
  args: {
    services: {
      ...services,
      getScore: () => Promise.resolve({ ...scoreDoc, latestRevisionId: latest.id }),
      getScoreRevision: () => Promise.resolve(pinned),
      getScoreRevisions: () => Promise.resolve([latest, pinned, first]),
      countComments: (_scoreId: string, revisionId: string) => Promise.resolve(revisionId === pinned.id ? 3 : 0),
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const preview = await canvas.findByRole("region", { name: "Prévia da partitura" });
    const history = await canvas.findByRole("region", { name: "Histórico de versões" });
    const comments = await canvas.findByRole("heading", { name: /Comentários/ });
    await expect(preview.compareDocumentPosition(history) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    await expect(comments.compareDocumentPosition(history) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    await expect(canvas.getByText("versão #2")).toBeVisible();
    // The pinned version, not the latest.
    await expect(canvas.getByRole("link", { name: "Abrir página da partitura" }))
      .toHaveAttribute("href", "/partituras/fixture-score/versoes/revision-2");
    await userEvent.click(within(preview).getByRole("tab", { name: /Flauta/ }));
    await expect(within(preview).getByRole("tab", { name: /Flauta/ })).toHaveAttribute("aria-selected", "true");

    const [newest, pinnedRow, oldest] = await within(history).findAllByRole("link");
    await expect(newest).toHaveTextContent(/Versão #3.*08\/02\/2026.*Bruno Santos.*Mais recente/);
    await expect(pinnedRow).toHaveTextContent(/Versão #2.*Fixada neste caderninho/);
    await expect(pinnedRow).not.toHaveTextContent("Mais recente");
    await expect(oldest).toHaveTextContent("Versão #1");
    await expect(await within(pinnedRow).findByText("3 comentários")).toBeVisible();
    await expect(newest).not.toHaveTextContent("comentário");
    await userEvent.click(oldest);
    await expect(await canvas.findByText("/partituras/fixture-score/versoes/revision-1")).toBeVisible();
    await userEvent.click(canvas.getByRole("link", { name: "Voltar à história" }));
    await expect(await canvas.findByText("versão #2")).toBeVisible();
  },
};

export const NoVersionHistory: Story = {
  args: {
    services: { ...services, getScoreRevisions: () => Promise.resolve([revisionDoc]) },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByText("Ainda não há versões anteriores.")).toBeVisible();
    await expect(canvas.getByRole("region", { name: "Prévia da partitura" })).toBeVisible();
  },
};

export const HistoryLoading: Story = {
  args: {
    services: { ...services, getScoreRevisions: () => pending() },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByRole("status", { name: "Carregando versões" })).toBeVisible();
    await expect(canvas.getByRole("region", { name: "Prévia da partitura" })).toBeVisible();
  },
};

export const HistoryUnavailable: Story = {
  args: {
    services: {
      ...services,
      getScoreRevisions: () => Promise.reject(new Error("Indisponível")),
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByRole("alert")).toHaveTextContent("Não foi possível carregar o histórico de versões.");
    await expect(canvas.getByRole("region", { name: "Prévia da partitura" })).toBeVisible();
  },
};

export const ForeignScore: Story = {
  args: {
    services: {
      ...services,
      getProjectBySlug: (slug: string) => Promise.resolve(
        slug === project.id ? project : { ...project, id: slug, slug, title: "Bloco vizinho" },
      ),
      getScoreRevision: () => Promise.resolve({
        ...revisionDoc, musicxml: { path: "fixture.musicxml", url: "/fixtures/score.musicxml" },
      }),
      getScore: () =>
        Promise.resolve({ ...scoreDoc, projectId: "bloco-vizinho" }),
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByText("de outro projeto")).toBeVisible();
    // Files are named after the score's own project.
    await expect(canvas.getByRole("link", { name: "Baixar .mscz" }))
      .toHaveAttribute("download", `Bloco vizinho - ${scoreDoc.title} - versão 2.mscz`);
    await expect(canvas.getByRole("link", { name: "Baixar MusicXML" }))
      .toHaveAttribute("download", `Bloco vizinho - ${scoreDoc.title} - versão 2.musicxml`);
  },
};

export const ForeignPrivateScore: Story = {
  args: {
    services: {
      ...services,
      countComments: fn(services.countComments),
      getMemberRole: () => Promise.resolve(undefined),
      getScore: () => Promise.resolve({
        ...scoreDoc, projectId: "bloco-vizinho", published: null,
      }),
    },
  },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByText("de outro projeto")).toBeVisible();
    // Owning the songbook's project gives no say over another project's score.
    await expect(canvas.queryByRole("button", { name: "Editar metadados" })).toBeNull();
    await expect(canvas.queryByRole("region", { name: "Solicitações de revisão" })).toBeNull();
    await expect(canvas.queryByText(comment.body)).not.toBeInTheDocument();
    await expect(canvas.queryByPlaceholderText("Escreva um comentário sobre esta versão")).not.toBeInTheDocument();
    await expect((await canvas.findAllByRole("link", { name: /Versão #/ })).length).toBeGreaterThan(0);
    await expect(args.services.countComments).not.toHaveBeenCalled();
  },
};

// A reviewer here who administers the score's own project.
export const ForeignScoreAdmin: Story = {
  args: {
    role: "reviewer",
    services: {
      ...services,
      getMemberRole: () => Promise.resolve("admin"),
      getScore: () => Promise.resolve({ ...scoreDoc, projectId: "bloco-vizinho" }),
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByRole("button", { name: "Editar metadados" })).toBeVisible();
    await expect(canvas.getByRole("region", { name: "Solicitações de revisão" }))
      .toHaveTextContent("bloco-vizinho · revision-2 · admin");
    await expect(canvas.queryByRole("link", { name: "Enviar nova versão" })).toBeNull();
  },
};

export const Editor: Story = {
  args: { role: "editor" },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByRole("region", { name: "Solicitações de revisão" }))
      .toHaveTextContent("bloco-exemplo · revision-2 · membro");
    await expect(canvas.queryByRole("button", { name: "Editar metadados" })).toBeNull();
  },
};

export const EditMetadata: Story = {
  args: {
    role: "admin",
    services: {
      ...services,
      getComments: fn(services.getComments),
      getScore: () => Promise.resolve({ ...scoreDoc, metadataOverride: { arranger: "Arranjador corrigido" } }),
    },
  },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByText(/Arranjador corrigido/)).toBeVisible();
    await expect(await canvas.findByText(comment.body)).toBeVisible();
    await userEvent.click(canvas.getByRole("button", { name: "Editar metadados" }));
    const dialog = await within(document.body).findByRole("dialog");
    await waitFor(() => expect(within(dialog).getByText(/vale para a partitura em todo o site/)).toBeVisible());
    const title = within(dialog).getByRole("textbox", { name: "Título" });
    await userEvent.clear(title);
    await userEvent.type(title, "Título corrigido");
    await userEvent.clear(within(dialog).getByRole("textbox", { name: "Arranjador" }));
    await userEvent.click(within(dialog).getByRole("button", { name: "Salvar" }));
    await expect(await canvas.findByRole("heading", { name: "Título corrigido", level: 2 })).toBeVisible();
    // Restoring the file's empty arranger clears the old correction.
    await expect(canvas.queryByText(/Arranjador corrigido/)).toBeNull();
    await expect(args.services.getComments).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(within(document.body).queryByRole("dialog")).toBeNull());
  },
};

export const MissingEntry: Story = {
  args: {
    services: {
      ...services,
      getSongbookRevision: () =>
        Promise.resolve({ ...bookRevision, pins: {} }),
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      await canvas.findByText(/não está mais neste caderninho/),
    ).toBeVisible();
  },
};

export const AccessDenied: Story = {
  args: { role: undefined, currentUser: null, services: { ...services, getScoreRevisions: fn(services.getScoreRevisions) } },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      await canvas.findByText(/não é membro deste projeto/),
    ).toBeVisible();
    await expect(canvas.queryByRole("region", { name: "Histórico de versões" })).toBeNull();
    await expect(args.services.getScoreRevisions).not.toHaveBeenCalled();
  },
};

export const Loading: Story = { args: { role: "loading" } };

export const SongbookNotFound: Story = {
  args: {
    services: { ...services, getSongbook: () => Promise.resolve(null) },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      await canvas.findByText("Caderninho não encontrado."),
    ).toBeVisible();
  },
};
