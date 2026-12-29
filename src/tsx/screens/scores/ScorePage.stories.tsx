import type { Meta, StoryObj } from "@storybook/react";
import { expect, userEvent, within, waitFor } from "@storybook/test";
import { ScorePageView } from "./ScorePageView";
import { projectPath } from "../../../lib/routes";
import {
  loadedScore,
  metadata,
  pending,
  scoreComponents,
  services,
  user,
} from "../../../../.storybook/fixtures/screens";
const meta = {
  title: "Screens/ScorePage",
  component: ScorePageView,
  parameters: {
    route: "/partituras/fixture-score",
    routePath: "/partituras/:scoreId/*",
  },
  args: {
    services,
    currentUser: user,
    collabEnabled: true,
    components: scoreComponents,
  },
} satisfies Meta<typeof ScorePageView>;
export default meta;
type Story = StoryObj<typeof ScorePageView>;

export const Review: Story = {
  play: async ({ canvasElement }) => {
    const history = await within(canvasElement).findByRole("region", { name: "Histórico de versões" });
    const [latest] = await within(history).findAllByRole("link");
    await expect(latest).toHaveTextContent("Mais recente");
  },
};
export const Public: Story = {
  args: { currentUser: null },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const link = await canvas.findByRole("link", { name: loadedScore.projectTitle });
    await expect(link).toHaveAttribute("href", projectPath(loadedScore.projectId));
    await expect(await canvas.findByText("Entre na sua conta para comentar.")).toBeVisible();
    await expect(canvas.queryByRole("textbox")).not.toBeInTheDocument();
  },
};
export const Legacy: Story = { args: { collabEnabled: false } };
export const Loading: Story = {
  args: { services: { ...services, loadScore: () => pending() } },
};
export const Error: Story = {
  args: {
    services: {
      ...services,
      loadScore: () =>
        Promise.reject(new globalThis.Error("Partitura não encontrada")),
    },
  },
};
export const NoParts: Story = {
  args: {
    services: {
      ...services,
      loadScore: () =>
        Promise.resolve({ ...metadata, ...loadedScore, parts: [] }),
    },
  },
};
export const Arrangement: Story = {
  args: {
    services: {
      ...services,
      loadScore: () => Promise.resolve({
        ...loadedScore,
        arrangement: { svgUrls: loadedScore.parts[0].svgUrls },
      }),
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const body = within(canvasElement.ownerDocument.body);
    const trigger = await canvas.findByRole("button", { name: "Arranjo completo" });
    await expect(body.queryByRole("dialog", { name: "Arranjo completo" })).not.toBeInTheDocument();
    await userEvent.click(trigger);
    const dialog = await body.findByRole("dialog", { name: "Arranjo completo" });
    // The modal fades in: wait until it is shown.
    await waitFor(() => expect(within(dialog).getByRole("button", { name: "Imprimir arranjo" })).toBeVisible());
    await userEvent.click(within(dialog).getByRole("button", { name: "Fechar arranjo" }));
    await waitFor(() => expect(body.queryByRole("dialog", { name: "Arranjo completo" })).not.toBeInTheDocument());
  },
};

export const EditMetadata: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      await canvas.findByRole("button", { name: "Editar metadados" }),
    );
    await waitFor(async () => {
      await expect(
        await within(document.body).findByRole("dialog"),
      ).toBeVisible();
    });
  },
};

// The file never had an arranger: clearing the correction must clear the page.
export const ClearCorrectedArranger: Story = {
  args: {
    services: {
      ...services,
      loadScore: () => Promise.resolve({ ...loadedScore, arranger: "Arranjador corrigido" }),
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByText(/Arranjador corrigido/)).toBeVisible();
    await userEvent.click(await canvas.findByRole("button", { name: "Editar metadados" }));
    const dialog = await within(document.body).findByRole("dialog");
    await userEvent.clear(within(dialog).getByRole("textbox", { name: "Arranjador" }));
    await userEvent.click(within(dialog).getByRole("button", { name: "Salvar" }));
    await waitFor(() => expect(within(document.body).queryByRole("dialog")).toBeNull());
    await expect(canvas.queryByText(/Arranjador corrigido/)).toBeNull();
  },
};

// The owner publishes the shown version without a songbook (task 027).
export const PublishDirectly: Story = {
  args: {
    services: {
      ...services,
      loadScore: () => Promise.resolve({
        ...loadedScore, publishedRevisionId: null, publishedInSongbooks: false,
      }),
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.queryByText("publicada")).not.toBeInTheDocument();
    await userEvent.click(await canvas.findByRole("button", { name: "Publicar esta versão" }));
    await expect(await canvas.findByRole("status")).toHaveTextContent("Versão publicada");
    await expect(canvas.getByText("publicada")).toBeVisible();
    await userEvent.click(canvas.getByRole("button", { name: "Despublicar versão" }));
    await waitFor(() => expect(canvas.queryByText("publicada")).not.toBeInTheDocument());
    await expect(canvas.getByRole("button", { name: "Publicar esta versão" })).toBeVisible();
  },
};
export const DirectlyPublished: Story = {
  args: {
    services: {
      ...services,
      loadScore: () => Promise.resolve({
        ...loadedScore, directPublishRevisionId: loadedScore.revisionId, publishedInSongbooks: false,
      }),
    },
  },
};
// Withdrawn, a published songbook's pin takes over; the page can't tell which
// version until it reloads.
export const WithdrawWithSongbook: Story = {
  args: {
    services: {
      ...services,
      loadScore: () => Promise.resolve({
        ...loadedScore, directPublishRevisionId: loadedScore.revisionId, publishedInSongbooks: true,
      }),
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByRole("button", { name: "Despublicar versão" }));
    await expect(await canvas.findByRole("status")).toHaveTextContent("caderninho publicado");
    await expect(canvas.queryByText("publicada")).not.toBeInTheDocument();
    await expect(canvas.getByRole("button", { name: "Publicar esta versão" })).toBeVisible();
  },
};
// A newer songbook pin shadows this direct publish; publishing again wins.
export const DirectPublishShadowed: Story = {
  args: {
    services: {
      ...services,
      loadScore: () => Promise.resolve({
        ...loadedScore,
        directPublishRevisionId: loadedScore.revisionId,
        publishedRevisionId: "songbook-pin",
        publishedInSongbooks: true,
      }),
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByRole("button", { name: "Publicar esta versão" }));
    await expect(await canvas.findByRole("status")).toHaveTextContent("Versão publicada");
    await expect(canvas.getByText("publicada")).toBeVisible();
    await expect(canvas.getByRole("button", { name: "Despublicar versão" })).toBeVisible();
  },
};
export const PublishFailed: Story = {
  args: {
    services: {
      ...services,
      loadScore: () => Promise.resolve({ ...loadedScore, publishedRevisionId: null }),
      setScoreDirectPublish: () => Promise.reject(new globalThis.Error("Sem permissão para publicar")),
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByRole("button", { name: "Publicar esta versão" }));
    await expect(await canvas.findByRole("status")).toHaveTextContent("Sem permissão para publicar");
    await expect(canvas.queryByText("publicada")).not.toBeInTheDocument();
  },
};

// Admins publish without a songbook too, but never delete (task 035).
export const AdminPublishDirectly: Story = {
  args: {
    services: {
      ...services,
      getMemberRole: () => Promise.resolve("admin"),
      loadScore: () => Promise.resolve({
        ...loadedScore, publishedRevisionId: null, publishedInSongbooks: false,
      }),
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByRole("button", { name: "Publicar esta versão" }));
    await expect(await canvas.findByRole("status")).toHaveTextContent("Versão publicada");
    await expect(canvas.getByRole("button", { name: "Despublicar versão" })).toBeVisible();
    await expect(canvas.queryByRole("button", { name: "Excluir partitura" })).not.toBeInTheDocument();
  },
};

export const Reviewer: Story = {
  args: {
    services: { ...services, getMemberRole: () => Promise.resolve("reviewer") },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await canvas.findByRole("heading", { name: loadedScore.title });
    await expect(canvas.queryByRole("button", { name: "Publicar esta versão" })).not.toBeInTheDocument();
  },
};
export const NoComments: Story = {
  args: { services: { ...services, getComments: () => Promise.resolve([]) } },
};
export const PickingComment: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      await canvas.findByRole("button", { name: "Marcar ponto" }),
    );
    await expect(
      canvas.getByRole("button", { name: "Clique na partitura…" }),
    ).toBeVisible();
  },
};
// A revision sent from the browser stores the MusicXML with the corrected instruments (025).
export const WithMusicXml: Story = {
  args: {
    currentUser: null,
    services: {
      ...services,
      loadScore: () =>
        Promise.resolve({ ...metadata, ...loadedScore, musicXmlUrl: "/fixtures/score.musicxml" }),
    },
  },
  play: async ({ canvasElement }) => {
    const link = await within(canvasElement).findByRole("link", { name: "Baixar MusicXML" });
    await expect(link).toHaveAttribute(
      "download",
      `${loadedScore.projectTitle} - ${loadedScore.title} - versão ${loadedScore.revisionNumber}.musicxml`,
    );
  },
};
