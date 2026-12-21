import type { Meta, StoryObj } from "@storybook/react";
import { expect, fn, userEvent, within } from "@storybook/test";
import { songbook } from "../../../../../.storybook/fixtures/screens";
import { songbookItems } from "../../../../../.storybook/fixtures/components";
import { SongbookPrintDialog } from "./SongbookPrintDialog";

const origin = { songbookId: songbook.id, baseRevisionId: "v1" };
const items = songbookItems([{ title: "Marcha", instruments: ["trompete"], pages: 2 }]).map((item) => {
  if (item.type !== "score") {return item;}
  const revision = item.score.latestRevision;
  return { ...item, revision: { ...revision, parts: revision.parts.map((part) => ({
    ...part, legacyTrumpet: { svg: part.svg, midi: part.midi, origin },
  })) } };
});
const meta = {
  title: "Components/SongbookPrintDialog",
  component: SongbookPrintDialog,
  args: {
    songbook,
    onHide: fn(),
    source: {
      revision: {
        covers: {}, fingeringBaseRevisionId: origin.baseRevisionId,
        print: { fallbacks: [], backSheetPageNumber: false, antiAssedioPages: false },
      },
      items,
    },
  },
} satisfies Meta<typeof SongbookPrintDialog>;
export default meta;
type Story = StoryObj<typeof SongbookPrintDialog>;

/** The saved choice of the old pirata on the trumpet's back (029); a two-page part has no verifiable back. */
export const UnverifiedDuplex: Story = {
  args: {
    source: {
      revision: {
        covers: {}, fingeringBaseRevisionId: origin.baseRevisionId,
        print: { fallbacks: [], backSheetPageNumber: false, antiAssedioPages: false, trumpetBack: "legacy" },
      },
      items,
    },
  },
  play: async () => {
    const dialog = within(await within(document.body).findByRole("dialog"));
    await expect(dialog.queryByRole("checkbox", { name: "Pirata antigo no verso" })).toBeNull();
    await userEvent.click(await dialog.findByRole("checkbox", { name: "Trompete" }));
    await expect(dialog.getByText("O trompete sai em frente e verso, com o pirata antigo no verso.")).toBeInTheDocument();
    await expect(dialog.queryByRole("checkbox", { name: "Trompete (pirata antigo)" })).toBeNull();
    await userEvent.click(dialog.getByRole("button", { name: "Baixar PDFs" }));
    await expect(await dialog.findByRole("alert")).toHaveTextContent("Verso não verificável: Marcha");
  },
};

/** With the number page saved for the trumpet, the test prints no old pirata. */
export const NumberPageBack: Story = {
  play: async () => {
    const dialog = within(await within(document.body).findByRole("dialog"));
    await userEvent.click(await dialog.findByRole("checkbox", { name: "Trompete" }));
    await expect(dialog.queryByText(/pirata antigo no verso/)).toBeNull();
  },
};

export const OrdinaryDuplicate: Story = {
  args: { source: { revision: { covers: {} }, items } },
  play: async () => {
    const dialog = within(await within(document.body).findByRole("dialog"));
    await expect(await dialog.findByRole("checkbox", { name: "Trompete" })).toBeInTheDocument();
    await expect(dialog.queryByRole("checkbox", { name: "Pirata antigo no verso" })).toBeNull();
  },
};
