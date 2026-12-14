import type { Meta, StoryObj } from "@storybook/react";
import { expect, within } from "@storybook/test";
import { ScoreDisplayView, type ScoreDisplayPart } from "./ScoreDisplayView";
import { cursorFixtureFrames, cursorFixturePages } from "../playbackCursor.fixture";
import { fakePlayer } from "../fakeMidiPlayer.fixture";

const part: ScoreDisplayPart = {
  name: "Flauta",
  instrument: "flauta",
  svgUrls: cursorFixturePages.map((svg) => `data:image/svg+xml,${encodeURIComponent(svg)}`),
  midiUrl: "#fixture-midi",
  playback: {
    midiUrl: "#fixture-midi",
    timingUrl: `data:application/json,${encodeURIComponent(JSON.stringify({ version: 1, frames: cursorFixtureFrames }))}`,
  },
};

const meta = {
  title: "Components/ScoreDisplay",
  component: ScoreDisplayView,
  args: {
    MidiPlayer: fakePlayer(true, 0),
    title: "Melodia de exemplo",
    composer: "Compositor de exemplo",
    sub: "",
    tags: [],
    parts: [part],
  },
} satisfies Meta<typeof ScoreDisplayView>;
export default meta;
type Story = StoryObj<typeof meta>;

// The band glides through the music while the playing note keeps its glow.
// The part's MIDI download is a button beside the player.
export const Playing: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const download = await canvas.findByRole("link", { name: "Baixar MIDI de Flauta" }, { timeout: 5000 });
    await expect(download).toHaveAttribute("target", "_blank");
    await expect(canvas.queryByText("sem MIDI")).toBeNull();
    // No arranger or lyrics: those lines are left out.
    await expect(canvas.queryByText("Arranjador:")).toBeNull();
    await expect(canvas.queryByText("Letra:")).toBeNull();
  },
};

// An arranger and lyrics: shown after the composer.
export const WithArrangerAndLyrics: Story = {
  args: { arranger: "Arranjador de exemplo", sub: "Ô abre alas" },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText("Arranjador:").parentElement).toHaveTextContent("Arranjador de exemplo");
    await expect(canvas.getByText("Letra:").parentElement).toHaveTextContent("Ô abre alas");
  },
};

// Paused in bar 6, on the second page: the band and the glow are on that page.
export const PausedOnSecondPage: Story = {
  args: { MidiPlayer: fakePlayer(false, 12450) },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const band = await canvas.findByTestId("playback-cursor", {}, { timeout: 5000 });
    // The band is drawn on the page it is in, over that page's score frame.
    await expect(band.parentElement?.querySelector("iframe")).toHaveAttribute("title", "Flauta · Página 2");
  },
};
