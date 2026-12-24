import type { Meta, StoryObj } from "@storybook/react";
import {
  fn,
  fireEvent,
  userEvent,
  within,
  expect,
  waitFor,
} from "@storybook/test";
import { Badge } from "react-bootstrap";
import { SongbookReader } from "./SongbookReader";
import {
  songbookFixture,
  pinnedVersionItems,
  songbookItems,
  type SongbookFixtureEntry,
} from "../../../../../.storybook/fixtures/components";

import type { NumberedSongbookItemViewModel } from "../../../../../types/viewModels";
import { cursorFixtureFrames, cursorFixturePages } from "../../scores/playbackCursor.fixture";
import { fakePlayer } from "../../scores/fakeMidiPlayer.fixture";

// The reader remembers the chosen instrument in localStorage; stories start
// from the songbook's first instrument in instrument order (Trompete) instead.
import { INSTRUMENT_KEY } from "../../../../lib/preferredInstrument";

// The score opens from `?musica=<number>`. Canvases at least 900px wide (and
// wider than tall, with a mouse) show it in a modal over the index; narrower
// ones show the phone/tablet full-screen view.
const openSong = (n: number) => ({
  route: `/?musica=${n}`,
});

const longSongbook: SongbookFixtureEntry[] = [
  "Aquecimento",
  ...[
    "Cidade Maravilhosa",
    "Mamãe Eu Quero",
    "Taj Mahal",
    "Me Dá um Dinheiro Aí, Me Dá, Me Dá, Me Dá (versão estendida do bloco)",
    "Sandália de Prata",
    "Allah-la-ô",
    "Índio Quer Apito",
    "Cabeleira do Zezé",
    "Máscara Negra",
    "Turma do Funil",
    "Pó de Mico",
    "Marcha do Remador",
  ].map((title) => ({ title })),
  "Cortejo pela Avenida Afonso Pena até a Praça da Estação",
  ...Array.from({ length: 12 }, (_, i) => ({ title: `Frevo nº ${i + 1}` })),
  "Dispersão",
  ...Array.from({ length: 12 }, (_, i) => ({ title: `Marchinha ${i + 1}` })),
  "Bis",
  ...Array.from({ length: 12 }, (_, i) => ({ title: `Samba ${i + 1}` })),
];

const meta = {
  title: "Components/SongbookReader",
  component: SongbookReader,
  parameters: { layout: "fullscreen", fullScreen: true },
  beforeEach: () => {
    try {
      localStorage.removeItem(INSTRUMENT_KEY);
    } catch {
      // Storage blocked: the reader falls back to the first instrument anyway.
    }
  },
  args: {
    title: "Carnaval 2026",
    items: songbookItems(songbookFixture),
    actions: <a href="#projeto">Bloco Exemplo</a>,
    onDownloadPdf: fn(() => Promise.resolve()),
  },
} satisfies Meta<typeof SongbookReader>;
export default meta;
type Story = StoryObj<typeof meta>;

// Index ----------------------------------------------------------------------

export const Index: Story = {};

// Converted in another songbook: the pinned version is enough to read its old pirata.
const origin = { songbookId: "another-book", baseRevisionId: "v1" };
const convertedItems = songbookItems([{ title: "Marcha", instruments: ["trompete"] }]).map((item) => {
  if (item.type !== "score") {return item;}
  const revision = item.revision ?? item.score.latestRevision;
  return { ...item, revision: { ...revision, parts: revision.parts.map((part) => ({
    ...part, legacyTrumpet: { svg: part.svg, midi: part.midi, origin },
  })) } };
});

export const ConvertedTrumpet: Story = {
  args: { items: convertedItems },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const picker = canvas.getByRole("combobox", { name: "Instrumento" });
    await expect(picker).toHaveValue("trompete");
    await userEvent.selectOptions(picker, "trompete-antigo");
    await expect(picker).toHaveDisplayValue("Trompete (pirata antigo)");
    await expect(canvas.queryByRole("button", { name: /Baixar PDF/ })).toBeNull();
  },
};

export const UnconvertedTrumpet: Story = {
  args: { items: songbookItems([{ title: "Marcha", instruments: ["trompete"] }]) },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole("option", { name: "Trompete" })).toBeInTheDocument();
    await expect(canvas.queryByRole("option", { name: "Trompete (pirata antigo)" })).toBeNull();
  },
};

export const WithBadges: Story = {
  args: {
    badges: (
      <>
        <Badge bg="secondary">não publicado</Badge>
        <Badge bg="warning">versão antiga</Badge>
      </>
    ),
  },
};

export const ScoresBeforeFirstSection: Story = {
  args: {
    items: songbookItems([
      { title: "Cidade Maravilhosa" },
      { title: "Mamãe Eu Quero" },
      "Cortejo",
      { title: "Frevo Mulher" },
      { title: "Sandália de Prata" },
    ]),
  },
};

// What a songbook saved with a blank section looks like (e.g. "teste1" on
// staging): a heading with no name and a count of 0.
export const EmptyUntitledSection: Story = {
  args: {
    items: songbookItems([
      "",
      "1",
      { title: "Cidade Maravilhosa" },
      { title: "Mamãe Eu Quero" },
      { title: "Taj Mahal" },
      { title: "Frevo Mulher" },
    ]),
  },
};

export const LongSongbook: Story = {
  args: {
    title: "Bloco de Rua — Repertório Completo do Carnaval de Belo Horizonte",
    items: songbookItems(longSongbook),
  },
};

export const RemovedScores: Story = {
  args: {
    items: songbookItems([
      "Aquecimento",
      { title: "Cidade Maravilhosa" },
      { title: "Mamãe Eu Quero", deleted: true },
      { title: "Taj Mahal" },
      "Cortejo",
      { title: "Frevo Mulher", deleted: true },
      { title: "Sandália de Prata" },
    ]),
  },
};

export const EmptySongbook: Story = {
  args: { items: [] },
};

export const CollapsedSection: Story = {
  play: async ({ canvasElement }) => {
    await userEvent.click(
      within(canvasElement).getByRole("button", { name: /Cortejo/ }),
    );
  },
};

// Sets the whole query at once: simulated keystrokes (userEvent.type) don't
// always reach React in embedded browsers.
const search = (canvasElement: HTMLElement, query: string) =>
  fireEvent.change(within(canvasElement).getByRole("searchbox"), {
    target: { value: query },
  });

// Search matches titles, composers and numbers; results show each song's
// section instead of grouping them under headings.
export const Searching: Story = {
  play: async ({ canvasElement }) => {
    await search(canvasElement, "prata");
    const canvas = within(canvasElement);
    await waitFor(() =>
      expect(canvas.queryByText("Cidade Maravilhosa")).toBeNull(),
    );
    await expect(canvas.getByText("Sandália de Prata")).toBeInTheDocument();
  },
};

export const NoSearchResults: Story = {
  play: async ({ canvasElement }) => {
    await search(canvasElement, "xote");
    await waitFor(() =>
      expect(
        within(canvasElement).getByText(/Nenhuma música encontrada/),
      ).toBeInTheDocument(),
    );
  },
};

// PDF ------------------------------------------------------------------------

export const PdfGenerating: Story = {
  args: { onDownloadPdf: fn(() => new Promise<void>(() => undefined)) },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole("button", { name: /Baixar PDF/ }));
    await expect(args.onDownloadPdf).toHaveBeenCalledWith("trompete");
    await expect(canvas.getByText(/Gerando/)).toBeInTheDocument();
  },
};

export const PdfFailed: Story = {
  args: {
    onDownloadPdf: fn(() => Promise.reject(new Error("fixture failure"))),
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole("button", { name: /Baixar PDF/ }));
    await waitFor(() => expect(canvas.getByRole("alert")).toBeInTheDocument());
  },
};

// Open score -----------------------------------------------------------------

export const ScoreOpen: Story = {
  parameters: openSong(3),
};

export const ScoreOpenTwoPages: Story = {
  parameters: openSong(4),
};

export const ScoreOpenMissingPart: Story = {
  args: {
    items: songbookItems([
      "Aquecimento",
      { title: "Cidade Maravilhosa" },
      { title: "Só Trompete", instruments: ["trompete"] },
      { title: "Taj Mahal" },
    ]),
  },
  parameters: openSong(2),
};

export const NoVersionLabels: Story = {
  args: { items: pinnedVersionItems },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText("Ary Barroso")).toBeVisible();
    await expect(canvas.getByText("Chiquinha Gonzaga")).toBeVisible();
    await expect(canvas.getByText("Compositor")).toBeVisible();
    await expect(canvas.getByText("Pixinguinha")).toBeVisible();
    await expect(canvas.queryByText(/(^|\/)v\d+/)).toBeNull();
  },
};
export const SearchNoVersionLabels: Story = {
  args: { items: pinnedVersionItems },
  play: async ({ canvasElement }) => {
    await search(canvasElement, "chiquinha");
    const canvas = within(canvasElement);
    await expect(await canvas.findByText("Chiquinha Gonzaga")).toBeVisible();
    await expect(canvas.queryByText(/(^|\/)v\d+/)).toBeNull();
    await expect(canvas.queryByText("Aquarela do Brasil")).toBeNull();
  },
};

// Playback -------------------------------------------------------------------

// A song whose parts play with the band: the cursor fixture's two pages, with
// its MIDI and timing.
const playableItems: NumberedSongbookItemViewModel[] = songbookItems([
  "Aquecimento",
  { title: "Melodia de exemplo" },
  { title: "Cidade Maravilhosa" },
]).map((item) =>
  item.type === "score" && item.index === 1
    ? {
        ...item,
        score: {
          ...item.score,
          latestRevision: {
            ...item.score.latestRevision,
            parts: item.score.latestRevision.parts.map((part) => ({
              ...part,
              svg: cursorFixturePages.map(
                (svg) => `data:image/svg+xml,${encodeURIComponent(svg)}`,
              ),
              playback: {
                midi: "#fixture-midi",
                timing: `data:application/json,${encodeURIComponent(
                  JSON.stringify({ version: 1, frames: cursorFixtureFrames }),
                )}`,
              },
            })),
          },
        },
      }
    : item,
);

// The top bar plays the part; the yellow band glides through the music and
// the page scrolls to keep it in view.
export const ScorePlaying: Story = {
  args: { items: playableItems, MidiPlayer: fakePlayer(true, 0) },
  parameters: openSong(1),
  play: async ({ canvasElement }) => {
    // Wide canvases open the score in a modal, outside the story root.
    const canvas = within(canvasElement.ownerDocument.body);
    await expect(
      await canvas.findByTestId("playback-cursor", {}, { timeout: 5000 }),
    ).toBeInTheDocument();
  },
};

// Paused in bar 6, on the second page: the band is drawn there.
export const ScorePausedOnSecondPage: Story = {
  args: { items: playableItems, MidiPlayer: fakePlayer(false, 12450) },
  parameters: openSong(1),
  play: async ({ canvasElement }) => {
    // Wide canvases open the score in a modal, outside the story root.
    const canvas = within(canvasElement.ownerDocument.body);
    const band = await canvas.findByTestId("playback-cursor", {}, { timeout: 5000 });
    await expect(band.parentElement?.querySelector("iframe")).toHaveAttribute(
      "title",
      "Melodia de exemplo, página 2",
    );
  },
};

// Parts rendered before playback timing existed play their plain MIDI, with
// no band.
export const ScorePlayerWithoutTiming: Story = {
  args: { MidiPlayer: fakePlayer(false, 0) },
  parameters: openSong(3),
  play: async ({ canvasElement }) => {
    // Wide canvases open the score in a modal, outside the story root.
    const canvas = within(canvasElement.ownerDocument.body);
    await expect(
      await canvas.findByRole("button", { name: "Reproduzir" }),
    ).toBeInTheDocument();
    await expect(canvas.queryByTestId("playback-cursor")).toBeNull();
  },
};
