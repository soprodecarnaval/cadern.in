import { useState, type ComponentProps } from "react";
import type { Meta, StoryObj } from "@storybook/react";
import { expect, fn, userEvent, waitFor, within } from "@storybook/test";
import type { AdminProject, AdminScore, AdminSongbook } from "../../../../functions/src/siteAdminData";
import { SiteAdminPageView } from "./SiteAdminPageView";

const date = Date.UTC(2026, 10, 18, 12);
const project = { id: "banda-do-coreto", name: "Banda do Coreto" };
const projectRow: AdminProject = { ...project, slug: project.id, ownerName: "Lia Campos", members: 8, date };
const songbooks: AdminSongbook[] = [
  { id: "cad_406", name: "Repertório do Coreto", project, published: true, date },
  { id: "cad_407", name: "Ensaios", project, published: false, date },
];
const march: AdminScore = {
  id: "par_108", name: "Marcha da Manhã", composer: "Lia Campos", date, project,
  published: true, versions: 4, forkedFrom: null,
};
const choro: AdminScore = {
  id: "par_106", name: "Choro da Ladeira", composer: "Iara Reis", date: date - 86_400_000, project,
  published: false, versions: 3,
  forkedFrom: { scoreId: "par_099", name: "Choro da Ladeira (original)", revisionId: "v2", version: 2 },
};

const meta = {
  title: "Screens/SiteAdminPage",
  component: SiteAdminPageView,
  parameters: { route: "/admin", routePath: "/admin", fullScreen: true },
  args: {
    section: "scores",
    state: { status: "ready", data: { section: "scores", rows: [march, choro] } },
    onSectionChange: fn(),
    onRetry: fn(),
    onUnpublishSongbook: fn<(id: string) => Promise<void>>(),
  },
} satisfies Meta<typeof SiteAdminPageView>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Scores: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole("tab", { name: "Partituras" })).toHaveAttribute("aria-selected", "true");
    await expect(canvas.getByRole("tabpanel", { name: "Partituras" })).toBeVisible();
    const search = canvas.getByRole("searchbox");
    await userEvent.type(search, "manha");
    await expect(canvas.getByRole("rowheader", { name: /Marcha da Manhã/ })).toBeVisible();
    await expect(canvas.queryByRole("rowheader", { name: /Choro/ })).not.toBeInTheDocument();
    await userEvent.selectOptions(canvas.getByRole("combobox", { name: "Publicação" }), "unpublished");
    await expect(canvas.getByRole("status")).toHaveTextContent("Nenhum resultado");
    await userEvent.click(canvas.getByRole("button", { name: "Limpar busca e filtros" }));
    await expect(search).toHaveFocus();
    await userEvent.selectOptions(canvas.getByRole("combobox", { name: "Publicação" }), "unpublished");
    const fork = within(canvas.getByRole("row", { name: /Choro da Ladeira/ }));
    await expect(fork.getByRole("cell", { name: "3" })).toBeVisible();
    await expect(fork.getByRole("cell", { name: "Derivada" })).toBeVisible();
    const details = fork.getByRole("button", { name: "Detalhes: Choro da Ladeira" });
    details.focus();
    await userEvent.keyboard("{Enter}");
    const body = within(canvasElement.ownerDocument.body);
    const dialog = within(await body.findByRole("dialog", { name: "Choro da Ladeira" }));
    await waitFor(() => expect(dialog.getByText("Choro da Ladeira (original) (par_099) · versão 2")).toBeVisible());
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(details).toHaveFocus());
  },
};

export const SwitchSections: Story = {
  render: function Render(args) {
    const [section, setSection] = useState(args.section);
    return <SiteAdminPageView {...args} section={section} onSectionChange={setSection}
      state={section === "projects" ? {
        status: "ready", data: { section, rows: [projectRow] },
      } : { status: "loading" }} />;
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const tabs = within(canvas.getByRole("tablist", { name: "Seções da administração" }));
    tabs.getByRole("tab", { name: "Partituras" }).focus();
    await userEvent.keyboard("{ArrowRight}");
    const projects = tabs.getByRole("tab", { name: "Projetos" });
    await expect(projects).toHaveFocus();
    await expect(projects).toHaveAttribute("aria-selected", "true");
    const panel = canvas.getByRole("tabpanel", { name: "Projetos" });
    await expect(projects).toHaveAttribute("aria-controls", panel.id);
    await expect(within(panel).getByRole("cell", { name: "Lia Campos" })).toBeVisible();
    await userEvent.click(tabs.getByRole("tab", { name: "Usuários" }));
    await expect(canvas.getByRole("tabpanel", { name: "Usuários" })).toBeVisible();
  },
};

export const Pagination: Story = {
  args: {
    state: {
      status: "ready",
      data: {
        section: "scores",
        rows: Array.from({ length: 11 }, (_, i) => ({
          ...march, id: `par_${i}`, name: `Partitura ${i + 1}`, date: date - i * 86_400_000,
        })),
      },
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole("button", { name: "Página anterior" })).toBeDisabled();
    await userEvent.click(canvas.getByRole("button", { name: "Próxima página" }));
    await expect(canvas.getByRole("status")).toHaveTextContent("11–11 de 11 registros");
    await expect(canvas.getByRole("button", { name: "Próxima página" })).toBeDisabled();
    await userEvent.selectOptions(canvas.getByRole("combobox", { name: "Ordenar por" }), "old");
    await expect(canvas.getAllByRole("rowheader")[0]).toHaveTextContent("Partitura 11");
    await expect(canvas.getByRole("status")).toHaveTextContent("1–10 de 11 registros");
  },
};

export const Projects: Story = {
  args: {
    section: "projects",
    state: { status: "ready", data: { section: "projects", rows: [
      projectRow,
      { ...projectRow, id: "sem-dono", name: "Projeto sem dono", slug: "sem-dono", ownerName: null },
    ] } },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole("columnheader", { name: "Dono" })).toBeVisible();
    await expect(canvas.getByRole("cell", { name: "Não informado" })).toBeVisible();
    await userEvent.type(canvas.getByRole("searchbox"), "lia");
    await expect(canvas.getByRole("cell", { name: "Lia Campos" })).toBeVisible();
    await expect(canvas.queryByRole("rowheader", { name: /Projeto sem dono/ })).not.toBeInTheDocument();
  },
};
export const Songbooks: Story = {
  args: {
    section: "songbooks",
    state: { status: "ready", data: { section: "songbooks", rows: songbooks } },
  },
};

function SongbookActions(args: ComponentProps<typeof SiteAdminPageView>) {
  const [rows, setRows] = useState(songbooks);
  return (
    <SiteAdminPageView {...args} section="songbooks" state={{ status: "ready", data: { section: "songbooks", rows } }}
      onUnpublishSongbook={async (id) => {
        await args.onUnpublishSongbook?.(id);
        setRows((previous) => previous.map((row) => row.id === id ? { ...row, published: false } : row));
      }} />
  );
}

export const UnpublishSongbook: Story = {
  args: {
    section: "songbooks",
    onUnpublishSongbook: fn<(id: string) => Promise<void>>(),
  },
  render: (args) => <SongbookActions {...args} />,
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    const body = within(canvasElement.ownerDocument.body);
    const unpublish = args.onUnpublishSongbook;
    if (!unpublish) { throw new globalThis.Error("Missing unpublish callback"); }
    const action = canvas.getByRole("button", { name: "Despublicar: Repertório do Coreto" });
    await expect(canvas.queryByRole("button", { name: "Despublicar: Ensaios" })).not.toBeInTheDocument();
    await userEvent.click(action);
    const heading = { name: "Despublicar caderninho?" };
    let dialog = within(await body.findByRole("dialog", heading));
    await userEvent.click(dialog.getByRole("button", { name: "Cancelar" }));
    await waitFor(() => expect(body.queryByRole("dialog")).not.toBeInTheDocument());
    await expect(unpublish).not.toHaveBeenCalled();

    await userEvent.selectOptions(canvas.getByRole("combobox", { name: "Publicação" }), "published");
    await userEvent.click(action);
    dialog = within(await body.findByRole("dialog", heading));
    let complete: () => void = () => { throw new globalThis.Error("Expected a pending request"); };
    unpublish.mockImplementationOnce(() =>
      new Promise<void>((resolve) => { complete = resolve; }));
    await userEvent.click(dialog.getByRole("button", { name: "Despublicar" }));
    await expect(dialog.getByRole("button", { name: "Despublicando…" })).toBeDisabled();
    await expect(dialog.getByRole("button", { name: "Cancelar" })).toBeDisabled();
    await userEvent.keyboard("{Escape}");
    await expect(dialog.getByRole("button", { name: "Despublicando…" })).toBeVisible();
    complete();
    await expect(await canvas.findByText(/foi despublicado/)).toBeVisible();
    await expect(unpublish).toHaveBeenCalledWith("cad_406");
    await expect(canvas.queryByRole("rowheader", { name: "Repertório do Coreto" })).not.toBeInTheDocument();
    await expect(canvas.getByRole("combobox", { name: "Publicação" })).toHaveValue("published");
    await waitFor(() => expect(canvas.getByRole("searchbox")).toHaveFocus());
    await userEvent.selectOptions(canvas.getByRole("combobox", { name: "Publicação" }), "unpublished");
    const row = within(canvas.getByRole("row", { name: /Repertório do Coreto/ }));
    await expect(row.getByText("Não publicado")).toBeVisible();
  },
};

export const UnpublishSongbookRetry: Story = {
  args: { section: "songbooks", onUnpublishSongbook: fn<(id: string) => Promise<void>>() },
  render: (args) => <SongbookActions {...args} />,
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    const body = within(canvasElement.ownerDocument.body);
    const unpublish = args.onUnpublishSongbook;
    if (!unpublish) { throw new globalThis.Error("Missing unpublish callback"); }
    unpublish.mockRejectedValueOnce(new globalThis.Error("Emulando falha da escrita"));
    await userEvent.click(canvas.getByRole("button", { name: "Despublicar: Repertório do Coreto" }));
    const modal = await body.findByRole("dialog", { name: "Despublicar caderninho?" });
    const dialog = within(modal);
    const confirm = dialog.getByRole("button", { name: "Despublicar" });
    await userEvent.click(confirm);
    await expect(await dialog.findByRole("alert")).toHaveTextContent("Não foi possível despublicar");
    // The row remains published until the server succeeds.
    await expect(canvas.getByText("Publicado", { exact: true })).toBeInTheDocument();
    await userEvent.click(confirm);
    await expect(await canvas.findByText(/foi despublicado/)).toBeVisible();
    await expect(unpublish).toHaveBeenCalledTimes(2);
  },
};

export const Users: Story = {
  args: {
    section: "users",
    state: { status: "ready", data: { section: "users", rows: [{
      id: "demo_uid", name: "cadern.in", siteAccount: true, date,
    }] } },
  },
};
export const Empty: Story = {
  args: { state: { status: "ready", data: { section: "scores", rows: [] } } },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole("status")).toHaveTextContent("Ainda não há registros");
  },
};
export const Loading: Story = { args: { state: { status: "loading" } } };
export const Error: Story = {
  args: { state: { status: "error" } },
  play: async ({ canvasElement, args }) => {
    await userEvent.click(within(canvasElement).getByRole("button", { name: "Tentar novamente" }));
    await expect(args.onRetry).toHaveBeenCalledOnce();
  },
};
export const Denied: Story = {
  args: { state: { status: "denied" } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole("heading", { name: "Página não encontrada" })).toBeVisible();
    await expect(canvas.queryByRole("table")).not.toBeInTheDocument();
    await expect(canvas.queryByRole("tablist")).not.toBeInTheDocument();
  },
};
