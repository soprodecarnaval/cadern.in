import type { Meta, StoryObj } from "@storybook/react";
import { expect, within } from "@storybook/test";
import { Badge } from "../../../atoms/Badge";
import { Button } from "../../../atoms/Button";
import { ScorePageHeader } from "./ScorePageHeader";

const files = {
  projectTitle: "Bloco de exemplo",
  msczUrl: "/fixtures/score.mscz",
  musicXmlUrl: "/fixtures/score.musicxml",
};

const meta = {
  title: "Components/ScorePageHeader",
  component: ScorePageHeader,
  args: { title: "Carnaval em Belo Horizonte", revisionNumber: 2, files },
} satisfies Meta<typeof ScorePageHeader>;
export default meta;
type Story = StoryObj<typeof ScorePageHeader>;

export const Complete: Story = {
  args: {
    badges: <Badge variant="accent">publicada</Badge>,
    context: "Fixada em Carnaval 2026",
    actions: (
      <>
        <Button size="sm">Enviar nova versão</Button>
        <Button size="sm" variant="secondary">Reformatar</Button>
        <Button size="sm" variant="secondary">Editar metadados</Button>
      </>
    ),
    destructiveAction: <Button size="sm" variant="danger-secondary">Excluir partitura</Button>,
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole("link", { name: "Baixar .mscz" })).toHaveAttribute(
      "download", "Bloco de exemplo - Carnaval em Belo Horizonte - versão 2.mscz",
    );
    await expect(canvas.getByRole("link", { name: "Baixar MusicXML" })).toHaveAttribute(
      "href", files.musicXmlUrl,
    );
  },
};

export const NarrowLongTitle: Story = {
  args: {
    ...Complete.args,
    title: "Uma partitura com um título bem comprido para caber em uma linha só",
  },
  decorators: [(Story) => <div style={{ width: 320 }}><Story /></div>],
  play: async ({ canvasElement }) => {
    const header = within(canvasElement).getByRole("heading", { level: 2 }).closest("header")!;
    await expect(header.scrollWidth).toBeLessThanOrEqual(header.clientWidth);
  },
};

/** Without actions or a MusicXML, as for older versions. */
export const DownloadOnly: Story = {
  args: { files: { ...files, musicXmlUrl: null } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole("link", { name: "Baixar .mscz" })).toBeVisible();
    await expect(canvas.queryByRole("link", { name: "Baixar MusicXML" })).toBeNull();
  },
};
