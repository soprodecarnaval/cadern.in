import { DialogStory } from "../../../../.storybook/fixtures/screens";
import type { Meta, StoryObj } from "@storybook/react";
import { expect, userEvent, within, waitFor } from "@storybook/test";
import { ProfileModalView } from "./ProfileModalView";
import { fail, pending, services, user } from "../../../../.storybook/fixtures/screens";
import { noop } from "../../../../.storybook/fixtures/components";

const meta = {
  title: "Screens/ProfileModal",
  component: ProfileModalView,
  render: (args) => <DialogStory args={args} Component={ProfileModalView} />,
  parameters: { route: "/", routePath: "/" },
  args: {
    show: true,
    onHide: noop,
    currentUser: user,
    services,
    inboxCount: 1,
  },
} satisfies Meta<typeof ProfileModalView>;
export default meta;
type Story = StoryObj<typeof ProfileModalView>;

export const Profile: Story = {};
export const Password: Story = {
  play: async () => {
    await userEvent.click(
      await within(document.body).findByRole("tab", { name: "Alterar senha" }),
    );
  },
};
export const Invitations: Story = {
  play: async () => {
    await userEvent.click(
      await within(document.body).findByRole("tab", { name: "Caixa de entrada (1)" }),
    );
    await waitFor(async () => {
      await expect(
        await within(document.body).findByRole("button", { name: "Aceitar" }),
      ).toBeVisible();
    });
  },
};
export const EmptyInbox: Story = {
  args: {
    services: {
      ...services,
      getPendingUserProjectInvitations: () => Promise.resolve([]),
    },
  },
  play: async () => {
    await userEvent.click(
      await within(document.body).findByRole("tab", { name: "Caixa de entrada (1)" }),
    );
    await waitFor(async () => {
      await expect(
        await within(document.body).findByText("Nenhum convite pendente."),
      ).toBeVisible();
    });
  },
};
export const ReviewRequestInbox: Story = {
  args: {
    initialTab: "inbox",
    inboxCount: 1,
    services: {
      ...services,
      getPendingUserProjectInvitations: () => Promise.resolve([]),
      listPendingScoreReviewRequests: () => Promise.resolve([{
        id: "review-1", projectId: "bloco-exemplo", scoreId: "fixture-score",
        revisionId: "older-version", assigneeId: user.uid, requesterId: "requester",
        status: "pending",
      }]),
    },
  },
  play: async () => {
    const modal = within(document.body);
    const tab = await modal.findByRole("tab", { name: "Caixa de entrada (1)" });
    await waitFor(() => expect(tab).toBeVisible());
    await expect(await modal.findByText("Nenhum convite pendente.")).toBeVisible();
    const link = await modal.findByRole("link", { name: /Revisar partitura/ });
    await expect(link).toHaveAttribute("href", "/partituras/fixture-score/versoes/older-version");
  },
};
export const InboxError: Story = {
  args: {
    initialTab: "inbox",
    services: { ...services, getPendingUserProjectInvitations: fail },
  },
  play: async () => {
    const modal = within(document.body);
    await waitFor(() => expect(modal.getByRole("alert")).toBeVisible());
    await expect(modal.getByRole("alert")).toHaveTextContent("Não foi possível carregar os convites.");
  },
};
export const LoadingInbox: Story = {
  args: {
    services: {
      ...services,
      getPendingUserProjectInvitations: () => pending(),
    },
  },
  play: async () => {
    await userEvent.click(
      await within(document.body).findByRole("tab", { name: "Caixa de entrada (1)" }),
    );
  },
};

async function profileDialog() {
  const dialog = await within(document.body).findByRole("dialog");
  await waitFor(() => expect(dialog).toHaveFocus());
  return within(dialog);
}
export const SaveSuccess: Story = {
  play: async () => {
    const dialog = await profileDialog();
    await userEvent.click(dialog.getByRole("button", { name: "Salvar" }));
    await waitFor(async () => {
      await expect(await dialog.findByText("Nome atualizado!")).toBeVisible();
    });
  },
};
export const SaveError: Story = {
  args: {
    services: {
      ...services,
      updateDisplayName: () =>
        Promise.reject(
          new globalThis.Error("Não foi possível atualizar o nome."),
        ),
    },
  },
  play: async () => {
    const dialog = await profileDialog();
    await userEvent.click(dialog.getByRole("button", { name: "Salvar" }));
    await waitFor(async () => {
      await expect(
        await dialog.findByText("Não foi possível atualizar o nome."),
      ).toBeVisible();
    });
  },
};
export const SavePending: Story = {
  args: { services: { ...services, updateDisplayName: () => pending() } },
  play: async () => {
    const dialog = await profileDialog();
    await userEvent.click(dialog.getByRole("button", { name: "Salvar" }));
    await expect(dialog.getByRole("button", { name: "Salvar" })).toBeDisabled();
  },
};
export const OpenedOnInvitations: Story = {
  args: { initialTab: "inbox" },
};
