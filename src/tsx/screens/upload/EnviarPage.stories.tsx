import type { Meta, StoryObj } from "@storybook/react";
import { useRef, useState } from "react";
import { expect, fn, userEvent, waitFor, within } from "@storybook/test";
import { DEFAULT_FORMATTING_PROFILE } from "../../../../types/formattingProfile";
import type { Part, ScoreSession } from "../../../lib/browserScore/types";
import type { RunSmartFormatting } from "../../../lib/smartFormatting/types";
import { applySmartFormatting, initialState, partRows, undoSmartFormatting, withInstrument, type EnviarState } from "./enviarState";
import { EnviarPageView, type EnviarPageViewProps } from "./EnviarPageView";
import { lowBrassOffer, withAdaptedRows, type LowBrassChoice } from "./lowBrassState";

const rows = partRows([
  { ordinal: 1, name: "Flauta", instruments: [{ id: "flute", soundId: "wind.flutes.flute", longName: "Flauta", shortName: "Fl." }] },
  { ordinal: 2, name: "Pete", instruments: [{ id: "bb-trumpet", soundId: "brass.trumpet.bflat", longName: "Trompete B♭", shortName: "Tpt." }] },
  { ordinal: 3, name: "Tuba", instruments: [{ id: "bb-tuba", soundId: "brass.tuba", longName: "Tuba B♭", shortName: "Tba." }] },
  { ordinal: 4, name: "Órgão", instruments: [{ id: "pipe-organ", soundId: "keyboard.organ.pipe", longName: "Órgão", shortName: "Org." }] },
]);
// A stand-in for an engraved page: five staff lines per system.
const sheet = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 171.7 98.2">${[10, 35, 60].map((y) =>
  [0, 2, 4, 6, 8].map((d) => `<line x1="2" x2="170" y1="${y + d}" y2="${y + d}" stroke="black" stroke-width="0.2"/>`).join("")).join("")}</svg>`;
const preview = (ordinal: number, extra = {}, fingeringScale = 0.9) => ({
  ordinal, svg: sheet, pageSvg: sheet, pages: 1, layout: { staffSpaceMm: 1.45, systems: 3, fillRatio: 0.82, fingeringScale },
  automaticFingeringSize: fingeringScale, warnings: [], rendering: false, ...extra,
});
const base: EnviarState = { ...initialState(), fileName: "Cilada.mscz", metadata: { title: "CILADA", composer: "Tim Maia", arranger: "Ana Silva", sub: "", tags: ["marcha"] }, rows };
const state = (change: Partial<EnviarState>): EnviarState => ({ ...base, ...change });

const meta = {
  title: "Screens/EnviarPage",
  component: EnviarPageView,
  args: {
    state: initialState(),
    context: { projectId: "bloco-exemplo" },
    signedIn: true,
    components: { MidiPlayer: ({ src }: { src: string }) => <p>MIDI: {src}</p> },
    onArrangementPreview: () => Promise.resolve({ svg: sheet, staffSpaceMm: 1.45 }),
    onCollision: fn(), onFile: fn(), onStep: fn(), onRows: fn(), onProfile: fn(), onMetadata: fn(), onEditing: fn(), onListen: fn(),
    onSend: fn(), onCancel: fn(), onDismissError: fn(), onReset: fn(),
  },
} satisfies Meta<typeof EnviarPageView>;
export default meta;
type Story = StoryObj<typeof EnviarPageView>;

export const Empty: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText("Arraste o arquivo .mscz para cá")).toBeVisible();
    await expect(canvas.getByText(/até 32 MB/)).toBeVisible();
    await expect(canvas.queryByRole("group", { name: "Dados da partitura" })).toBeNull();
  },
};

export const LoadingEngine: Story = {
  args: { state: state({ status: { kind: "loading-engine" } }) },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole("status")).toHaveTextContent("Baixando o motor de partituras");
  },
};

export const Parts: Story = {
  args: { state: state({ step: "partes" }) },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole("group", { name: "Dados da partitura" })).toHaveTextContent("CILADA");
    // Piratas are chosen in Formatação: here only plain instruments, and no pirata column.
    await expect(canvas.getByLabelText("Instrumento de Pete")).toHaveValue("trompete");
    await expect(canvas.queryByRole("columnheader", { name: "Piratas" })).toBeNull();
    await expect(canvas.queryByRole("option", { name: "trompete pirata" })).toBeNull();
    await expect(canvas.getByLabelText("Enviar Órgão")).toBeDisabled();
    await expect(canvas.getByRole("button", { name: "Continuar" })).toBeEnabled();
  },
};

export const WithoutComposer: Story = {
  args: { state: state({ step: "partes", metadata: { ...base.metadata, composer: " " } }) },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole("group", { name: "Dados da partitura" })).toHaveTextContent(/^CILADA$/);
  },
};

export const Data: Story = {
  args: { state: state({ step: "dados" }) },
  render: function Render(args) {
    const [metadata, setMetadata] = useState(args.state.metadata);
    return <EnviarPageView {...args} state={{ ...args.state, metadata }} onMetadata={(next) => { setMetadata(next); args.onMetadata(next); }} />;
  },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    const identity = canvas.getByRole("group", { name: "Dados da partitura" });
    await expect(canvas.getByRole("listitem", { current: "step" })).toHaveTextContent("Dados");
    await expect(within(identity).getByText("CILADA", { exact: true })).toBeVisible();
    await expect(within(identity).getByText("Tim Maia", { exact: true })).toBeVisible();
    await expect(canvas.getByLabelText("Título")).toHaveValue("CILADA");
    await expect(canvas.getByLabelText("Compositor")).toHaveValue("Tim Maia");
    await expect(canvas.getByLabelText("Tags")).toHaveValue("marcha");
    await userEvent.type(canvas.getByLabelText("Tags"), ", frevo,");
    await expect(canvas.getByLabelText("Tags")).toHaveValue("marcha, frevo,");
    await expect(args.onMetadata).toHaveBeenLastCalledWith(expect.objectContaining({ tags: ["marcha", "frevo"] }));
    await userEvent.clear(canvas.getByLabelText("Título"));
    await expect(identity).toHaveTextContent("Título não informado");
    await expect(canvas.getByRole("alert")).toHaveTextContent("Dê um título à partitura.");
    await expect(canvas.getByRole("button", { name: "Formatar 3 partes" })).toBeDisabled();
    await userEvent.type(canvas.getByLabelText("Título"), "Cilada");
    await userEvent.clear(canvas.getByLabelText("Compositor"));
    await userEvent.type(canvas.getByLabelText("Compositor"), "Compositor de exemplo");
    await expect(within(identity).getByText("Cilada", { exact: true })).toBeVisible();
    await expect(within(identity).getByText("Compositor de exemplo", { exact: true })).toBeVisible();
    await userEvent.click(canvas.getByRole("button", { name: "Formatar 3 partes" }));
    await expect(args.onStep).toHaveBeenLastCalledWith("formatacao");
  },
};

const savedScore: NonNullable<EnviarState["saved"]> = {
  kind: "version",
  source: { scoreId: "cilada", revisionId: "r1" },
  metadata: { title: "Cilada", composer: "Compositor de exemplo", arranger: "Ana Silva", sub: "", tags: ["marcha", "carnaval"] },
  corrected: [],
};
const newVersion = (saved: Partial<typeof savedScore> = {}) => state({
  step: "dados",
  metadata: savedScore.metadata,
  saved: { ...savedScore, ...saved },
  fileMetadata: { title: "CILADA v3 final", composer: "", arranger: "Ana Silva", sub: "Trecho de exemplo da letra", tags: ["marcha"] },
});

// A new version starts from the saved data; what the file says is next to it (042).
export const NewVersionData: Story = {
  args: { state: newVersion(), context: { projectId: "bloco-exemplo", scoreId: "cilada" } },
  render: Data.render,
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    const title = canvas.getByLabelText("Título");
    await expect(title).toHaveValue("Cilada");
    await expect(title).toHaveAccessibleDescription("No arquivo: CILADA v3 final");
    await expect(canvas.getByLabelText("Letra")).toHaveValue("");
    await expect(canvas.getByLabelText("Letra")).toHaveAccessibleDescription("No arquivo: Trecho de exemplo da letra");
    await expect(canvas.getByLabelText("Tags")).toHaveValue("marcha, carnaval");
    // Nothing is shown for what the file leaves empty.
    await expect(canvas.getByLabelText("Compositor")).not.toHaveAccessibleDescription();
    await expect(canvas.queryByText(/Este arquivo é/)).toBeNull();
    await userEvent.type(canvas.getByLabelText("Letra"), "Outra letra");
    await expect(args.onMetadata).toHaveBeenLastCalledWith({ ...savedScore.metadata, sub: "Outra letra" });
  },
};

export const NewVersionCorrectedByAdmin: Story = {
  ...NewVersionData,
  args: { ...NewVersionData.args, state: newVersion({ corrected: ["title", "tags"] }) },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByLabelText("Título")).toHaveAttribute("readonly");
    await expect(canvas.getByLabelText("Título")).toHaveAccessibleDescription("Corrigido por um admin. No arquivo: CILADA v3 final");
    await userEvent.type(canvas.getByLabelText("Tags"), ", frevo");
    await expect(canvas.getByLabelText("Tags")).toHaveValue("marcha, carnaval");
    await expect(canvas.getByLabelText("Compositor")).not.toHaveAttribute("readonly");
    await expect(canvas.getByRole("button", { name: "Formatar 3 partes" })).toBeEnabled();
  },
};

// Sent from the project: the screen says which score the file belongs to.
export const RecognizedVersionData: Story = {
  args: { state: newVersion() },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByText(/^Este arquivo é uma nova versão de “Cilada”\./)).toBeVisible();
  },
};

export const CopyData: Story = {
  args: { state: newVersion({ kind: "fork", projectTitle: "Bloco Vizinho" }) },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByText(/^Este arquivo é de “Cilada”, do projeto Bloco Vizinho\. O envio cria uma cópia neste projeto\./)).toBeVisible();
  },
};

export const StepFooter: Story = {
  args: { state: state({ step: "partes" }) },
  render: function Render(args) {
    const [step, setStep] = useState(args.state.step);
    return <EnviarPageView {...args} state={{ ...args.state, step }} onStep={setStep} />;
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const footerFollows = async (name: string, button: HTMLElement) => {
      const section = await canvas.findByRole("region", { name });
      const footer = canvasElement.querySelector(".enviar-step-actions")!;
      const bounds = section.getBoundingClientRect();
      await expect(footer.getBoundingClientRect().top).toBeGreaterThanOrEqual(bounds.bottom);
      await expect(button.getBoundingClientRect().right).toEqual(bounds.right);
    };
    const first = canvas.getByRole("button", { name: "Continuar" });
    await footerFollows("Partes", first);
    await userEvent.click(first);
    const data = await canvas.findByRole("button", { name: "Formatar 3 partes" });
    await footerFollows("Dados", data);
    await userEvent.click(data);
    const format = await canvas.findByRole("button", { name: "Continuar" });
    await footerFollows("Formatação", format);
    await userEvent.click(format);
    await footerFollows("Enviar", await canvas.findByRole("button", { name: "Enviar partitura" }));
  },
};

export const Formatting: Story = {
  args: {
    state: state({
      step: "formatacao",
      profile: DEFAULT_FORMATTING_PROFILE,
      previews: {
        1: preview(1),
        2: preview(2, { rendering: true }),
        3: preview(3, { pages: 2, warnings: [{ code: "SHEET_OVERFLOW", message: "" }] }),
      },
    }),
  },
  render: function Render(args) {
    const [editing, setEditing] = useState(args.state.editing);
    return <EnviarPageView {...args} state={{ ...args.state, editing }} onEditing={setEditing} />;
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.queryByRole("region", { name: "Toda a partitura" })).toBeNull();
    // One part at a time, in tabs; the tuba's tab is marked for its warning.
    await expect(canvas.getAllByRole("tab")).toHaveLength(3);
    await expect(canvas.getAllByRole("tab")[0]).toHaveTextContent("Trompete");
    await userEvent.click(canvas.getByRole("tab", { name: "Flauta" }));
    await expect(canvas.getByRole("tab", { name: "Flauta" })).toHaveAttribute("aria-selected", "true");
    const part = within(canvas.getByRole("region", { name: "Parte: Flauta" }));
    const spacing = within(part.getByRole("group", { name: /^Espaçamento$/ }));
    await expect(spacing.getByRole("checkbox", { name: "Espaçamento uniforme de notas e pausas" })).toBeChecked();
    await expect(part.getByRole("spinbutton", { name: "Tamanho da pauta (mm)" })).toHaveValue("1,45");
    const positioning = within(part.getByRole("group", { name: "Posicionamento" }));
    await expect(positioning.getByRole("button", { name: "Desfazer último movimento" })).toBeDisabled();
    await expect(positioning.getByRole("button", { name: "Restaurar posições" })).toBeDisabled();
    await expect(canvas.queryByRole("button", { name: "Ouvir" })).toBeNull();
    await expect(canvas.queryByText(/Pauta de 1,45 mm/)).toBeNull();
    await userEvent.click(canvas.getByRole("tab", { name: /Tuba/ }));
    await expect(canvas.getByRole("region", { name: "Parte: Tuba" })).toBeVisible();
    await expect(canvas.getByText(/Não coube em uma página/)).toBeVisible();
    await userEvent.click(canvas.getByRole("tab", { name: /Trompete/ }));
    await expect(within(canvas.getByRole("region", { name: "Parte: Trompete" })).getByRole("radio", { name: "Posições (1–7)" })).toBeChecked();
    await expect(canvas.getByText("Atualizando…")).toBeVisible();
  },
};

export const Reformat: Story = {
  args: {
    context: { projectId: "bloco-exemplo", scoreId: "cilada", baseRevisionId: "r1", mode: "reformat" },
    state: state({ step: "formatacao", partsFromRevision: true, profile: DEFAULT_FORMATTING_PROFILE, previews: { 1: preview(1), 2: preview(2), 3: preview(3) } }),
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    // Parts (from the stored MusicXML) and data are the stored revision's: the reformat opens on the formatting.
    const steps = within(canvas.getByRole("list", { name: "Etapas do envio" })).getAllByRole("listitem");
    await expect(steps.map((step) => step.textContent)).toEqual(["1 Formatação", "2 Enviar"]);
    await expect(steps[0]).toHaveAttribute("aria-current", "step");
    await expect(canvas.queryByRole("button", { name: "Voltar aos dados" })).toBeNull();
    await expect(canvas.getByRole("button", { name: "Continuar" })).toBeEnabled();
  },
};

// A revision without a MusicXML part map reformats from its .mscz: the parts come first, to remap them.
export const ReformatFromMscz: Story = {
  args: {
    context: { projectId: "bloco-exemplo", scoreId: "cilada", baseRevisionId: "r1", mode: "reformat" },
    state: state({ step: "partes", profile: DEFAULT_FORMATTING_PROFILE }),
  },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    const steps = within(canvas.getByRole("list", { name: "Etapas do envio" })).getAllByRole("listitem");
    await expect(steps.map((step) => step.textContent)).toEqual(["1 Partes", "2 Formatação", "3 Enviar"]);
    await expect(steps[0]).toHaveAttribute("aria-current", "step");
    await expect(canvas.queryByRole("button", { name: "Trocar arquivo" })).toBeNull();
    // The stored data is kept: Continuar skips Dados.
    await userEvent.click(canvas.getByRole("button", { name: "Continuar" }));
    await expect(args.onStep).toHaveBeenCalledWith("formatacao");
  },
};

export const FingeringSize: Story = {
  args: {
    state: state({
      step: "formatacao",
      previews: { 1: preview(1), 2: preview(2, {}, 0.75), 3: preview(3, {}, 0.9) },
    }),
  },
  render: function Render(args) {
    const [profile, setProfile] = useState(args.state.profile);
    const [editing, setEditing] = useState(args.state.editing);
    return <EnviarPageView {...args} state={{ ...args.state, profile, editing }} onProfile={setProfile} onEditing={setEditing} />;
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const size = () => canvas.getByRole("spinbutton", { name: "Tamanho dos números" });
    const mode = (name: string) => within(canvas.getByRole("group", { name: "Tamanho dos números" })).getByRole("radio", { name });
    const adjust = (direction: "Aumentar" | "Diminuir") => canvas.getByRole("button", { name: `${direction}: Tamanho dos números` });

    await userEvent.click(canvas.getByRole("tab", { name: "Trompete" }));
    await expect(mode("Automático")).toBeChecked();
    await expect(size()).toHaveValue("0,75");
    await userEvent.click(adjust("Aumentar"));
    await expect(mode("Fixo")).toBeChecked();
    await expect(size()).toHaveValue("0,80");

    await userEvent.click(canvas.getByRole("tab", { name: "Tuba" }));
    await expect(mode("Automático")).toBeChecked();
    await expect(size()).toHaveValue("0,90");
    await userEvent.click(adjust("Diminuir"));
    await expect(size()).toHaveValue("0,85");

    await userEvent.click(canvas.getByRole("tab", { name: "Trompete" }));
    await expect(size()).toHaveValue("0,80");
    await userEvent.click(mode("Automático"));
    await expect(size()).toHaveValue("0,75");

    await userEvent.click(canvas.getByRole("tab", { name: "Tuba" }));
    await expect(mode("Fixo")).toBeChecked();
    await expect(size()).toHaveValue("0,85");

    // A value typed in, with a comma, applies at once and fixes the size.
    const staff = () => canvas.getByRole("spinbutton", { name: "Tamanho da pauta (mm)" });
    const staffMode = (name: string) => within(canvas.getByRole("group", { name: "Tamanho da pauta" })).getByRole("radio", { name });
    await expect(staffMode("Automático")).toBeChecked();
    await userEvent.clear(staff());
    await userEvent.type(staff(), "3,5");
    await expect(staffMode("Fixo")).toBeChecked();
    await expect(staff()).toHaveValue("3,5");
    await expect(staff()).toHaveAttribute("aria-valuenow", "3.5");
    // Out of range: a hint, and the applied value stays.
    await userEvent.clear(staff());
    await userEvent.type(staff(), "9");
    await expect(staff()).toHaveAttribute("aria-invalid", "true");
    await expect(canvas.getByText("Use um valor de 0,80 a 8,00 mm.")).toBeVisible();
    await userEvent.tab();
    await expect(staff()).toHaveValue("3,50");
    await userEvent.click(staff());
    await userEvent.keyboard("{ArrowUp}");
    await expect(staff()).toHaveValue("3,55");
  },
};

export const ApplyToAllParts: Story = {
  args: {
    state: state({
      step: "formatacao",
      previews: { 1: preview(1), 2: preview(2, {}, 0.75), 3: preview(3, {}, 0.9) },
    }),
  },
  render: function Render(args) {
    const [profile, setProfile] = useState(args.state.profile);
    const [rows, setRows] = useState(args.state.rows);
    const [editing, setEditing] = useState(args.state.editing);
    return <EnviarPageView {...args} state={{ ...args.state, profile, rows, editing }} onProfile={setProfile} onRows={(next, formatting) => { setRows(next); if (formatting) {setProfile(formatting);} }} onEditing={setEditing} />;
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const field = (name: string) => canvas.getByRole("spinbutton", { name });
    const fixed = (group: string) => within(canvas.getByRole("group", { name: group })).getByRole("radio", { name: "Fixo" });
    await userEvent.click(canvas.getByRole("tab", { name: "Trompete" }));
    await userEvent.clear(field("Tamanho da pauta (mm)"));
    await userEvent.type(field("Tamanho da pauta (mm)"), "2,5");
    await userEvent.click(canvas.getByRole("button", { name: "Aumentar: Tamanho dos números" }));
    await userEvent.click(canvas.getByRole("button", { name: "Aplicar a todas as partes: Tamanho da pauta" }));
    // The confirmation floats at the top right, outside the settings column.
    const body = within(canvasElement.ownerDocument.body);
    const notice = body.getByText("Tamanho da pauta aplicado a 2 outras partes.");
    await expect(notice.closest(".enviar-controls")).toBeNull();
    await expect(notice.closest("[role=status]")).toHaveClass("enviar-toast-region");
    // Fingering size goes only to the other parts with fingerings (the tuba, not the flute).
    await userEvent.click(canvas.getByRole("button", { name: "Aplicar a todas as partes: Tamanho dos números" }));
    await expect(body.getByText("Tamanho dos números aplicado a 1 outra parte.")).toBeVisible();

    await userEvent.click(canvas.getByRole("tab", { name: "Tuba" }));
    await expect(fixed("Tamanho da pauta")).toBeChecked();
    await expect(field("Tamanho da pauta (mm)")).toHaveValue("2,50");
    await expect(fixed("Tamanho dos números")).toBeChecked();
    await expect(field("Tamanho dos números")).toHaveValue("0,80");
    await userEvent.click(canvas.getByRole("tab", { name: "Flauta" }));
    await expect(field("Tamanho da pauta (mm)")).toHaveValue("2,50");
    await expect(canvas.queryByRole("group", { name: "Tamanho dos números" })).toBeNull();
    // Still shown after a tab switch; it closes with its button, or by itself after 5 s.
    await userEvent.click(body.getByRole("button", { name: "Fechar aviso" }));
    await expect(body.queryByText(/aplicado a/)).toBeNull();
    await userEvent.click(canvas.getByRole("tab", { name: "Trompete" }));
    await userEvent.click(canvas.getByRole("button", { name: "Aplicar a todas as partes: Tamanho da pauta" }));
    await expect(body.getByText("Tamanho da pauta aplicado a 2 outras partes.")).toBeVisible();
    await waitFor(() => expect(body.queryByText(/aplicado a/)).toBeNull(), { timeout: 6000 });

    // Piratas: a third choice turns the numbers off; applied to the other parts that can have them.
    const piratas = (name: string) => within(canvas.getByRole("group", { name: "Piratas" })).getByRole("radio", { name });
    await userEvent.click(piratas("Desligado"));
    await expect(piratas("Desligado")).toBeChecked();
    await expect(canvas.queryByRole("group", { name: "Tamanho dos números" })).toBeNull();
    await userEvent.click(canvas.getByRole("button", { name: "Aplicar a todas as partes: Piratas" }));
    await expect(body.getByText("Piratas aplicados a 1 outra parte.")).toBeVisible();
    await userEvent.click(canvas.getByRole("tab", { name: "Tuba" }));
    await expect(piratas("Desligado")).toBeChecked();
    await userEvent.click(piratas("Pistos"));
    await expect(canvas.getByRole("group", { name: "Tamanho dos números" })).toBeVisible();
    await userEvent.click(canvas.getByRole("button", { name: "Aplicar a todas as partes: Piratas" }));
    await userEvent.click(canvas.getByRole("tab", { name: "Trompete" }));
    await expect(piratas("Pistos")).toBeChecked();
    await userEvent.click(canvas.getByRole("tab", { name: "Flauta" }));
    await expect(canvas.queryByRole("group", { name: "Piratas" })).toBeNull();
  },
};

// Trombones read positions, never valves: no "Pistos" on a trombone, and a
// trumpet's "Pistos" isn't applied to it.
const tromboneRows = partRows([
  { ordinal: 1, name: "Pete", instruments: [{ id: "bb-trumpet", soundId: "brass.trumpet.bflat", longName: "Trompete B♭", shortName: "Tpt." }] },
  { ordinal: 2, name: "Trombone", instruments: [{ id: "trombone", soundId: "brass.trombone", longName: "Trombone", shortName: "Tbn." }] },
]);
export const TrombonePiratas: Story = {
  args: {
    state: state({ step: "formatacao", rows: tromboneRows, previews: { 1: preview(1), 2: preview(2) } }),
  },
  render: ApplyToAllParts.render,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const piratas = () => within(canvas.getByRole("group", { name: "Piratas" }));
    await userEvent.click(canvas.getByRole("tab", { name: "Trombone" }));
    await expect(piratas().getByRole("radio", { name: "Posições (1–7)" })).toBeChecked();
    await expect(piratas().queryByRole("radio", { name: "Pistos" })).toBeNull();
    await userEvent.click(canvas.getByRole("tab", { name: "Trompete" }));
    await userEvent.click(piratas().getByRole("radio", { name: "Pistos" }));
    await expect(canvas.queryByRole("button", { name: "Aplicar a todas as partes: Piratas" })).toBeNull();
  },
};

// The arranger already wrote the piratas: "Do arquivo" keeps them, and cadern.in adds none.
export const FileFingerings: Story = {
  args: ApplyToAllParts.args,
  render: ApplyToAllParts.render,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const piratas = (name: string) => within(canvas.getByRole("group", { name: "Piratas" })).getByRole("radio", { name });
    await userEvent.click(canvas.getByRole("tab", { name: "Trompete" }));
    await expect(piratas("Posições (1–7)")).toBeChecked();
    await userEvent.click(piratas("Do arquivo"));
    await expect(piratas("Do arquivo")).toBeChecked();
    // Still a pirata part: its numbers keep a size.
    await expect(canvas.getByRole("group", { name: "Tamanho dos números" })).toBeVisible();
    // The clean-up no longer has its own switch for the file's fingerings.
    const cleanup = within(canvas.getByRole("group", { name: "Limpeza" }));
    await expect(cleanup.queryByRole("checkbox", { name: /dedilhados/ })).toBeNull();
    const removeStaffText = cleanup.getByRole("checkbox", { name: "Tirar textos de pauta" });
    await expect(removeStaffText).not.toBeChecked();
    await userEvent.click(removeStaffText);
    await expect(removeStaffText).toBeChecked();
  },
};

export const ChosenInstrument: Story = {
  // The file says flute; the user filed the part as trompete, so it is formatted as one.
  args: {
    state: state({
      step: "formatacao",
      rows: rows.map((row) => (row.name === "Flauta" ? withInstrument(row, "trompete") : row)),
      previews: { 1: preview(1), 2: preview(2), 3: preview(3) },
    }),
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole("tab", { name: "Trompete 1" })).toHaveAttribute("aria-selected", "true");
    await expect(within(canvas.getByRole("group", { name: "Piratas" })).getByRole("radio", { name: "Posições (1–7)" })).toBeChecked();
    await expect(canvas.getByRole("group", { name: "Tamanho dos números" })).toBeVisible();
  },
};

export const Uploading: Story = {
  args: {
    state: state({
      step: "enviar",
      status: { kind: "uploading", progress: { stage: "uploading", filesUploaded: 4, filesTotal: 9 } },
      target: { kind: "version", scoreId: "bloco-exemplo-cilada", title: "Cilada" },
    }),
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const identity = canvas.getByRole("group", { name: "Dados da partitura" });
    const steps = canvas.getByRole("list", { name: "Etapas do envio" });
    await expect(identity.compareDocumentPosition(steps) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    await expect(within(identity).getByText("CILADA", { exact: true })).toBeVisible();
    await expect(within(identity).getByText("Tim Maia", { exact: true })).toBeVisible();
    await expect(within(identity).queryByText("Partitura", { exact: true })).toBeNull();
    await expect(canvas.getByText("Nova versão de “Cilada”")).toBeVisible();
    await expect(canvas.getByRole("status")).toHaveTextContent("Enviando arquivos (4 de 9)");
    await expect(canvas.getByRole("button", { name: "Enviando…" })).toBeDisabled();
  },
};

export const Done: Story = {
  args: {
    state: state({
      step: "feito",
      result: { identity: { scoreId: "bloco-exemplo-cilada", revisionId: "cilada-1" }, target: { kind: "new", scoreId: "bloco-exemplo-cilada" }, repin: "updated" },
    }),
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText("O caderninho passou a usar esta versão.")).toBeVisible();
    await expect(canvas.getByRole("link", { name: "Ver a partitura" })).toHaveAttribute("href", "/partituras/bloco-exemplo-cilada/versoes/cilada-1");
  },
};

export const Error: Story = {
  args: {
    state: state({
      step: "enviar",
      status: { kind: "error", message: "Esta partitura foi atualizada por outra pessoa desde que este link foi gerado." },
    }),
  },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole("alert")).toHaveTextContent("atualizada por outra pessoa");
  },
};

// A tenor sax part on a trumpet staff, as the Carnaval 2026 template has it: the part name wins (024).
const misfiled = partRows([
  { ordinal: 1, name: "SAX TENOR", instruments: [{ id: "bb-trumpet", soundId: "brass.trumpet.bflat", longName: "Trompete B♭", shortName: "Tpt." }] },
  { ordinal: 2, name: "PETE", instruments: [{ id: "bb-trumpet", soundId: "brass.trumpet.bflat", longName: "Trompete B♭", shortName: "Tpt." }] },
]);
export const PartNameOverInstrument: Story = {
  args: { state: state({ step: "partes", rows: misfiled }) },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByLabelText("Instrumento de SAX TENOR")).toHaveValue("sax tenor");
    await expect(canvas.getByText(/No MuseScore: trompete\. Usando o nome da parte; confira\./)).toBeVisible();
    await expect(canvas.getByLabelText("Instrumento de PETE")).toHaveValue("trompete");
  },
};

// Two parts with the same name (023): each keeps its own row, tab and settings.
const repeated = partRows([
  { ordinal: 1, name: "PETE", instruments: [{ id: "bb-trumpet", soundId: "brass.trumpet.bflat", longName: "Trompete B♭", shortName: "Tpt." }] },
  { ordinal: 2, name: "PETE", instruments: [{ id: "bb-trumpet", soundId: "brass.trumpet.bflat", longName: "Trompete B♭", shortName: "Tpt." }] },
  { ordinal: 3, name: "TUBA", instruments: [{ id: "bb-tuba", soundId: "brass.tuba", longName: "Tuba B♭", shortName: "Tba." }] },
]);
export const RepeatedParts: Story = {
  args: {
    state: state({
      step: "formatacao",
      rows: repeated,
      previews: { 1: preview(1), 2: preview(2, {}, 1.2), 3: preview(3) },
      profile: { ...DEFAULT_FORMATTING_PROFILE, parts: { "#2": { fingering: { size: 1.2 } } } },
    }),
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const tabs = canvas.getAllByRole("tab");
    await expect(tabs).toHaveLength(3);
    await expect(tabs[0]).toHaveAttribute("aria-selected", "true");
  },
};

// The engine could not draw one part: the tab warns and the preview says how to send the others.
export const PartCannotBeDrawn: Story = {
  args: {
    state: state({
      step: "formatacao",
      previews: {
        1: preview(1),
        2: { ...preview(2), svg: "", pageSvg: "", error: "Não foi possível desenhar esta parte. Desmarque-a em Partes para enviar as outras." },
        3: preview(3),
      },
      editing: 2,
    }),
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText(/Não foi possível desenhar esta parte/)).toBeVisible();
    await expect(canvas.getByRole("tab", { name: /⚠/ })).toBeVisible();
  },
};

// Smart formatting (041). The engine is injected: no session, no real engine.
const formatting = state({ step: "formatacao", previews: { 1: preview(1), 2: preview(2), 3: preview(3) } });
const smartHandlers = { onRun: fn(), onUndo: fn(), onCloseNotice: fn() };
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Larger piratas on the trumpet; the tuba gets cut at the bottom and needs review. */
const engineWithReview: RunSmartFormatting = async (_session, parts, _profile, { signal, onProgress }) => {
  for (const [index, { part }] of parts.entries()) {
    onProgress?.({ done: index, total: parts.length, part: part.name });
    await pause(30);
    signal.throwIfAborted();
  }
  return {
    version: 0,
    parts: parts.map(({ part }) => ({
      ordinal: part.ordinal,
      formatting: part.ordinal === 2 ? { staffSize: 1.6, fingering: { size: 0.8 } } : {},
      pages: [],
      unresolved: [],
      warnings: part.ordinal === 3 ? [{ kind: "trimmed", sides: ["bottom"] }, { kind: "staff-reduced-for-fingerings", fromMm: 1.8, toMm: 1.6 }] : [],
    })),
  };
};

/** Runs until cancelled. */
const engineUntilCancelled: RunSmartFormatting = (_session, parts, _profile, { signal, onProgress }) => new Promise((_resolve, reject) => {
  onProgress?.({ done: 0, total: parts.length, part: parts[0].part.name });
  signal.addEventListener("abort", () => reject(new DOMException("Cancelled", "AbortError")), { once: true });
});

/** What useEnviarFlow does around the engine: run, progress, cancel, apply, undo. */
function SmartFormattingHarness({ args, engine }: { args: EnviarPageViewProps; engine: RunSmartFormatting }) {
  const [current, setCurrent] = useState(args.state);
  const running = useRef<AbortController | null>(null);
  const spies = args.smartFormatting ?? smartHandlers;
  const change = (patch: (state: EnviarState) => Partial<EnviarState>) => setCurrent((state) => ({ ...state, ...patch(state) }));
  const confirm = async (ordinals: readonly number[]) => {
    spies.onRun(ordinals);
    const controller = new AbortController();
    running.current = controller;
    change(() => ({ status: { kind: "smart-formatting" } }));
    const targets = rows.filter((row) => ordinals.includes(row.ordinal))
      .map((row) => ({ part: { ordinal: row.ordinal, name: row.name } as Part, instrument: row.instrument! }));
    try {
      const result = await engine({} as ScoreSession, targets, current.profile, {
        signal: controller.signal,
        onProgress: (progress) => change(() => ({ status: { kind: "smart-formatting", progress } })),
        useProfile: () => undefined,
      });
      change((state) => ({ ...applySmartFormatting(state, result), status: { kind: "idle" } }));
    } catch {
      // Cancelled: the draft stays as it was.
    }
  };
  return <EnviarPageView {...args} state={current}
    onEditing={(editing) => change(() => ({ editing }))}
    onCancel={() => {
      args.onCancel();
      running.current?.abort();
      change(() => ({ status: { kind: "idle" } }));
    }}
    smartFormatting={{
      onRun: (ordinals) => void confirm(ordinals),
      onUndo: () => { spies.onUndo(); change(undoSmartFormatting); },
      onCloseNotice: () => { spies.onCloseNotice(); change((state) => ({ smartFormatting: { ...state.smartFormatting, notice: null } })); },
    }} />;
}

// The flag gates the manual controls.
export const SmartFormattingFlagOff: Story = {
  args: { state: formatting },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole("button", { name: "Restaurar posições" })).toBeVisible();
    await expect(canvas.queryByRole("button", { name: /Ajuste automático/ })).toBeNull();
    await expect(canvas.queryByRole("button", { name: "Ajustar todas as partes" })).toBeNull();
  },
};

export const SmartFormattingFromButton: Story = {
  args: { state: formatting, smartFormatting: smartHandlers },
  render: function Render(args) { return <SmartFormattingHarness args={args} engine={engineWithReview} />; },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    const trigger = canvas.getByRole("button", { name: /Ajuste automático/ });
    await expect(trigger).toHaveAccessibleName("Ajuste automático");
    await userEvent.click(trigger);
    await expect(args.smartFormatting?.onRun).toHaveBeenCalledWith([2]);
    await expect(within(document.body).queryByRole("dialog")).toBeNull();
  },
};

// While it runs: progress and Cancelar in the status area.
export const SmartFormattingRunning: Story = {
  args: { state: { ...formatting, status: { kind: "smart-formatting", progress: { done: 1, total: 3, part: "Pete" } } }, smartFormatting: smartHandlers },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    const status = canvasElement.querySelector(".enviar-status")!;
    await expect(status).toHaveTextContent("Ajustando parte 2 de 3…");
    await expect(canvas.getByRole("button", { name: /Ajuste automático/ })).toBeDisabled();
    await expect(canvas.getByRole("button", { name: "Continuar" })).toBeDisabled();
    await userEvent.click(within(status as HTMLElement).getByRole("button", { name: "Cancelar" }));
    await expect(args.onCancel).toHaveBeenCalled();
  },
};

// Cancelled during the run: nothing changes.
export const SmartFormattingCancelled: Story = {
  args: { state: formatting, smartFormatting: smartHandlers },
  render: function Render(args) { return <SmartFormattingHarness args={args} engine={engineUntilCancelled} />; },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const status = canvasElement.querySelector(".enviar-status") as HTMLElement;
    await userEvent.click(canvas.getByRole("button", { name: /Ajuste automático/ }));
    await waitFor(() => expect(status).toHaveTextContent("Ajustando parte 1 de 1…"));
    await userEvent.click(within(status).getByRole("button", { name: "Cancelar" }));
    await expect(status).toHaveTextContent("");
    await expect(canvas.getByRole("spinbutton", { name: "Tamanho da pauta (mm)" })).toHaveValue("1,45");
    await expect(canvas.queryByText("Revisar")).toBeNull();
    await expect(within(document.body).queryByText(/partes? ajustadas?/)).toBeNull();
  },
};

// The result: sizes applied, a report with undo, and "Revisar" on the part that needs a look.
export const SmartFormattingResult: Story = {
  args: { state: formatting, smartFormatting: smartHandlers },
  render: function Render(args) { return <SmartFormattingHarness args={args} engine={engineWithReview} />; },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    const body = within(document.body);
    await userEvent.click(canvas.getByRole("button", { name: "Ajustar todas as partes" }));
    await expect(args.smartFormatting?.onRun).toHaveBeenCalledWith(expect.arrayContaining([1, 2, 3]));
    await expect(await body.findByText("3 partes ajustadas · Revisar 1")).toBeVisible();
    await expect(canvas.getByRole("spinbutton", { name: "Tamanho da pauta (mm)" })).toHaveValue("1,60");
    const tuba = canvas.getByRole("tab", { name: /Tuba.*Revisar/ });
    await expect(canvas.getAllByText("Revisar")).toHaveLength(1);
    await userEvent.click(tuba);
    const reasons = canvas.getByRole("list", { name: "Motivos para revisar" });
    await expect(reasons).toHaveTextContent("Algo ficou cortado embaixo.");
    await expect(canvas.queryByRole("checkbox", { name: "Mostrar ajustes" })).toBeNull();
    await expect(reasons).toHaveTextContent("A pauta foi reduzida de 1,80 mm para 1,60 mm para aumentar os piratas.");
    await userEvent.click(body.getByRole("button", { name: "Desfazer ajuste automático" }));
    await expect(args.smartFormatting?.onUndo).toHaveBeenCalled();
    await expect(canvas.queryByText("Revisar")).toBeNull();
    await expect(body.queryByText(/partes ajustadas/)).toBeNull();
    await userEvent.click(canvas.getByRole("tab", { name: "Trompete" }));
    await expect(canvas.getByRole("spinbutton", { name: "Tamanho da pauta (mm)" })).toHaveValue("1,45");
  },
};

// Tuba adaptation (016). The score has a B♭ tuba and no bombardino or tuba E♭.
const lowBrassParts = [{ ordinal: 3, instruments: [{ id: "bb-tuba", soundId: "brass.tuba", longName: "Tuba B♭", shortName: "Tba." }] }];
const lowBrassHandlers = { offer: lowBrassOffer(rows, lowBrassParts), working: false, error: null, onChange: fn() };
// Notes moved per adapted part, as the fixture "session" reports them.
const MOVED = { bombardino: 14, "tuba eb": 2 } as const;
const adaptedState = (choice: LowBrassChoice, current: EnviarState): EnviarState => ({
  ...current,
  lowBrass: choice,
  rows: withAdaptedRows(current.rows, choice.targets.map((target, index) => ({ ordinal: 5 + index, target, moved: MOVED[target] }))),
  previews: current.step === "formatacao"
    ? { ...current.previews, ...Object.fromEntries(choice.targets.map((_, index) => [5 + index, preview(5 + index)])) }
    : current.previews,
});

function LowBrassHarness({ args }: { args: EnviarPageViewProps }) {
  const [current, setCurrent] = useState(args.state);
  const handlers = args.lowBrass!;
  return <EnviarPageView {...args} state={current} onEditing={(editing) => setCurrent((value) => ({ ...value, editing }))}
    lowBrass={{ ...handlers, onChange: (choice) => { handlers.onChange(choice); setCurrent((value) => adaptedState(choice, value)); } }} />;
}

export const LowBrassAdaptationOffered: Story = {
  args: { state: state({ step: "partes" }), lowBrass: lowBrassHandlers },
  render: function Render(args) { return <LowBrassHarness args={args} />; },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    const group = canvas.getByRole("group", { name: "Adaptar do arranjo de tuba" });
    await expect(group).toHaveAccessibleDescription(/sobem ou descem uma oitava/);
    const bombardino = within(group).getByRole("checkbox", { name: "Bombardino" });
    await expect(bombardino).not.toBeChecked();
    await expect(within(group).getByRole("checkbox", { name: "Tuba E♭" })).not.toBeChecked();
    // One tuba part: no source to pick.
    await expect(within(group).queryByLabelText("Parte de origem")).toBeNull();
    await userEvent.click(bombardino);
    await expect(args.lowBrass?.onChange).toHaveBeenCalledWith({ source: 3, targets: ["bombardino"] });
    await expect(canvas.getByRole("rowheader", { name: /Bombardino/ })).toHaveTextContent("14 notas oitavadas");
    await expect(canvas.getByLabelText("Enviar Bombardino")).toBeChecked();
    await userEvent.click(bombardino);
    await expect(canvas.queryByRole("rowheader", { name: /Bombardino/ })).toBeNull();
  },
};

export const LowBrassAdaptationChecked: Story = {
  args: { state: adaptedState({ source: 3, targets: ["bombardino", "tuba eb"] }, state({ step: "partes" })), lowBrass: lowBrassHandlers },
  render: function Render(args) { return <LowBrassHarness args={args} />; },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole("checkbox", { name: "Bombardino" })).toBeChecked();
    await expect(canvas.getByRole("checkbox", { name: "Tuba E♭" })).toBeChecked();
    await expect(canvas.getByRole("rowheader", { name: /Tuba E♭/ })).toHaveTextContent("2 notas oitavadas");
    // An adapted part keeps its instrument.
    await expect(canvas.queryByLabelText("Instrumento de Bombardino")).toBeNull();
  },
};

export const LowBrassAdaptationSeveralTubas: Story = {
  args: {
    state: state({ step: "partes" }),
    lowBrass: { ...lowBrassHandlers, offer: { sources: [{ ordinal: 3, name: "Tuba" }, { ordinal: 6, name: "Tuba 2" }], targets: ["bombardino", "tuba eb"] } },
  },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await userEvent.selectOptions(canvas.getByLabelText("Parte de origem"), "Tuba 2");
    await expect(args.lowBrass?.onChange).toHaveBeenCalledWith({ source: 6, targets: [] });
  },
};

// The score already has a bombardino: only the tuba E♭ is offered.
export const LowBrassAdaptationTargetPresent: Story = {
  args: { state: state({ step: "partes" }), lowBrass: { ...lowBrassHandlers, offer: { sources: [{ ordinal: 3, name: "Tuba" }], targets: ["tuba eb"] } } },
  play: async ({ canvasElement }) => {
    const group = within(canvasElement).getByRole("group", { name: "Adaptar do arranjo de tuba" });
    await expect(within(group).getAllByRole("checkbox").map((box) => box.closest("label")?.textContent)).toEqual(["Tuba E♭"]);
  },
};

export const LowBrassAdaptationFlagOff: Story = {
  args: { state: state({ step: "partes" }) },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).queryByRole("group", { name: "Adaptar do arranjo de tuba" })).toBeNull();
  },
};

export const LowBrassAdaptationWorking: Story = {
  args: { state: { ...state({ step: "partes" }), lowBrass: { source: 3, targets: ["bombardino"] } }, lowBrass: { ...lowBrassHandlers, working: true } },
  play: async ({ canvasElement }) => {
    const group = within(canvasElement).getByRole("group", { name: "Adaptar do arranjo de tuba" });
    await expect(within(group).getByRole("checkbox", { name: "Bombardino" })).toBeDisabled();
    await expect(within(group).getByRole("status")).toHaveTextContent("Adaptando a tuba…");
  },
};

export const LowBrassAdaptationFailed: Story = {
  args: {
    state: state({ step: "partes" }),
    lowBrass: { ...lowBrassHandlers, error: "Não foi possível adaptar a tuba. As outras partes podem ser enviadas." },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole("alert")).toHaveTextContent("Não foi possível adaptar a tuba");
    await expect(canvas.getByRole("button", { name: "Continuar" })).toBeEnabled();
  },
};

// A reformat from the stored MusicXML skips Partes: the option is in Formatação.
export const LowBrassAdaptationReformat: Story = {
  args: {
    context: { projectId: "bloco-exemplo", scoreId: "cilada", baseRevisionId: "r1", mode: "reformat" },
    state: state({ step: "formatacao", partsFromRevision: true, previews: { 1: preview(1), 2: preview(2), 3: preview(3) } }),
    lowBrass: lowBrassHandlers,
  },
  render: function Render(args) { return <LowBrassHarness args={args} />; },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole("checkbox", { name: "Tuba E♭" }));
    const tab = await canvas.findByRole("tab", { name: /Tuba Eb/ });
    await expect(tab).toHaveTextContent("Adaptada");
  },
};
