import type { Meta, StoryObj } from "@storybook/react";
import { expect, fn, userEvent, within, waitFor } from "@storybook/test";
import { HomePageView } from "./HomePageView";
import { collection, homeComponents, storage, user } from "../../../../.storybook/fixtures/screens";

const meta = {
  title: "Screens/HomePage",
  component: HomePageView,
  parameters: { route: "/montar", routePath: "/montar", fullScreen: true },
  args: {
    currentUser: user,
    collection,
    storage,
    collabEnabled: true,
    components: homeComponents,
    onRequestLogin: fn(),
  },
} satisfies Meta<typeof HomePageView>;
export default meta;
type Story = StoryObj<typeof HomePageView>;

export const PopulatedBuilder: Story = {};
export const SignedOut: Story = { args: { currentUser: null } };
export const Legacy: Story = { args: { collabEnabled: false } };
export const Loading: Story = {
  args: { collection: { ...collection, status: "loading" } },
};
export const CollectionError: Story = {
  args: { collection: { ...collection, status: "error" } },
};
export const Empty: Story = {
  args: {
    collection: { ...collection, allScores: [], search: () => [] },
    storage: { ...storage, restoreBuilderItems: () => [] },
  },
};
export const NoSearchResults: Story = {
  play: async ({ canvasElement }) => {
    await userEvent.type(
      within(canvasElement).getByRole("searchbox"),
      "inexistente",
    );
  },
};
export const SaveDialog: Story = {
  play: async ({ canvasElement }) => {
    await userEvent.click(
      within(canvasElement).getByRole("button", { name: "Salvar caderninho" }),
    );
    await waitFor(async () => {
      await expect(
        await within(document.body).findByRole("dialog"),
      ).toBeVisible();
    });
  },
};
// The column divider (wide screens only; phones stack both columns).
export const ResultadosCollapsed: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      canvas.getByRole("button", { name: "Recolher Resultados" }),
    );
    await expect(
      canvas.getByRole("button", { name: "Mostrar Resultados" }),
    ).toHaveFocus();
  },
};
export const CaderninhoCollapsed: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      canvas.getByRole("button", { name: "Recolher Caderninho" }),
    );
    await expect(
      canvas.getByRole("button", { name: "Mostrar Caderninho" }),
    ).toHaveFocus();
  },
};
// Arriving from "Pesquisar músicas": the Caderninho starts hidden.
export const SearchOnly: Story = {
  args: { initialCollapsed: "right" },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole("button", { name: "Mostrar Caderninho" }),
    ).toBeInTheDocument();
  },
};
// Adding a song from there brings the Caderninho back.
export const SearchOnlyAddShowsCaderninho: Story = {
  args: { initialCollapsed: "right" },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.type(canvas.getByRole("searchbox"), "a");
    const [add] = await canvas.findAllByRole("button", { name: /^Adicionar / });
    await userEvent.click(add);
    await expect(
      canvas.getByRole("button", { name: "Recolher Caderninho" }),
    ).toBeInTheDocument();
  },
};
