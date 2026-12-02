import type { Meta, StoryObj } from "@storybook/react";
import { expect, userEvent, within, waitFor } from "@storybook/test";
import { ProjectSettingsPageView } from "./ProjectSettingsPageView";
import { fail, services, user } from "../../../../../.storybook/fixtures/screens";

const meta = {
  title: "Screens/ProjectSettingsPage",
  component: ProjectSettingsPageView,
  parameters: {
    route: "/bloco-exemplo/config",
    routePath: "/:slug/config",
  },
  args: { services, currentUser: user, myRole: "owner" },
} satisfies Meta<typeof ProjectSettingsPageView>;
export default meta;
type Story = StoryObj<typeof ProjectSettingsPageView>;

export const Owner: Story = {};
export const Admin: Story = { args: { myRole: "admin" } };
export const Forbidden: Story = { args: { myRole: "reviewer" } };
export const SignedOut: Story = { args: { currentUser: null } };
export const Loading: Story = { args: { myRole: "loading" } };
export const NotFound: Story = {
  args: {
    services: { ...services, getProjectBySlug: () => Promise.resolve(null) },
  },
};
export const NoInvitations: Story = {
  args: {
    services: {
      ...services,
      getProjectUserProjectInvitations: () => Promise.resolve([]),
      getProjectEmailInvitations: () => Promise.resolve([]),
    },
  },
};
export const SaveError: Story = {
  args: { services: { ...services, updateProjectTitle: fail } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      await canvas.findByRole("button", { name: "Salvar" }),
    );
    await waitFor(async () => {
      await expect(
        await canvas.findByText("Não foi possível salvar. Tente novamente."),
      ).toBeVisible();
    });
  },
};
export const InviteWithoutAccount: Story = {
  args: {
    services: {
      ...services,
      findUserForInvite: () => Promise.resolve({ status: "not-found" as const }),
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.type(
      await canvas.findByLabelText("E-mail"),
      "  Nova.Pessoa@Exemplo.com ",
    );
    await userEvent.click(canvas.getByRole("button", { name: "Convidar" }));
    await waitFor(async () => {
      await expect(
        await canvas.findByText(/Ainda não há conta com nova\.pessoa@exemplo\.com/),
      ).toBeVisible();
    });
  },
};
export const InviteError: Story = {
  args: { services: { ...services, findUserForInvite: fail } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.type(await canvas.findByLabelText("E-mail"), "ana@x.com");
    await userEvent.click(canvas.getByRole("button", { name: "Convidar" }));
    await waitFor(async () => {
      await expect(
        await canvas.findByText("Não foi possível enviar o convite. Tente novamente."),
      ).toBeVisible();
    });
  },
};
