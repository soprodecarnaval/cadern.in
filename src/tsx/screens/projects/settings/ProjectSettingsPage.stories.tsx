import type { Meta, StoryObj } from "@storybook/react";
import { expect, fn, userEvent, within, waitFor } from "@storybook/test";
import { ProjectSettingsPageView } from "./ProjectSettingsPageView";
import { fail, members, services, user } from "../../../../../.storybook/fixtures/screens";
import type { ProjectMemberDoc } from "../../../../../types/docs";
import type { ProjectPendingInvitation } from "../../../../lib/db";

const otherMember = members[1];
const membersAs = (role: ProjectMemberDoc["role"]) =>
  () => Promise.resolve(members.map((member) =>
    member.uid === user.uid ? { ...member, role } : member));

const meta = {
  title: "Screens/ProjectSettingsPage",
  component: ProjectSettingsPageView,
  parameters: {
    route: "/bloco-exemplo/config",
    routePath: "/:slug/config",
  },
  args: { services, currentUser: user },
} satisfies Meta<typeof ProjectSettingsPageView>;
export default meta;
type Story = StoryObj<typeof ProjectSettingsPageView>;

export const Owner: Story = {};
export const Admin: Story = {
  args: { services: { ...services, getProjectMembers: membersAs("admin") } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await canvas.findByRole("heading", { name: "Membros" });
    await expect(canvas.queryByRole("button", { name: /transferir projeto/i })).not.toBeInTheDocument();
    const roles = within(canvas.getByLabelText("Papel", { exact: true }));
    await expect(roles.queryByRole("option", { name: "Admin" })).not.toBeInTheDocument();
  },
};
export const Forbidden: Story = {
  args: { services: { ...services, getProjectMembers: membersAs("reviewer") } },
};
export const SignedOut: Story = { args: { currentUser: null } };
export const Loading: Story = {
  args: {
    services: {
      ...services,
      getProjectMembers: () => new Promise(() => { /* Still loading. */ }),
    },
  },
};
export const NotFound: Story = {
  args: {
    services: { ...services, getProjectBySlug: () => Promise.resolve(null) },
  },
};
export const NoInvitations: Story = {
  args: {
    services: {
      ...services,
      getProjectPendingInvitations: () => Promise.resolve([]),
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

const transfer = fn(services.transferProjectOwnership);
const promote = fn(services.updateProjectMemberRole);
export const PromoteMember: Story = {
  args: { services: { ...services, updateProjectMemberRole: promote } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const select = await canvas.findByLabelText(`Papel de ${otherMember.displayName}`);
    await userEvent.selectOptions(select, "admin");
    await expect(promote).toHaveBeenCalledWith("bloco-exemplo", otherMember.uid, "admin");
    await expect(select).toHaveValue("admin");
  },
};
export const TransferOwnership: Story = {
  args: { services: { ...services, transferProjectOwnership: transfer } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const body = within(canvasElement.ownerDocument.body);
    const open = await canvas.findByRole("button", {
      name: `Transferir projeto para ${otherMember.displayName}`,
    });
    await userEvent.click(open);
    let dialog = within(await body.findByRole("dialog", { name: "Transferir projeto" }));
    await userEvent.click(dialog.getByRole("button", { name: "Cancelar" }));
    await waitFor(() => expect(body.queryByRole("dialog")).not.toBeInTheDocument());
    await expect(transfer).not.toHaveBeenCalled();
    await userEvent.click(open);
    dialog = within(await body.findByRole("dialog", { name: "Transferir projeto" }));
    await userEvent.click(dialog.getByRole("button", { name: "Confirmar transferência" }));
    await expect(transfer).toHaveBeenCalledWith("bloco-exemplo", otherMember.uid);
    await expect(await canvas.findByRole("status")).toHaveTextContent("Projeto transferido");
    const newOwner = canvas.getByRole("row", { name: new RegExp(otherMember.displayName) });
    await expect(within(newOwner).getByText("Dono")).toBeVisible();
    await expect(canvas.queryByRole("button", { name: /transferir projeto/i })).not.toBeInTheDocument();
  },
};

export const TransferError: Story = {
  args: { services: { ...services, transferProjectOwnership: fail } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const body = within(canvasElement.ownerDocument.body);
    await userEvent.click(await canvas.findByRole("button", { name: /transferir projeto para/i }));
    const dialog = within(await body.findByRole("dialog"));
    await userEvent.click(dialog.getByRole("button", { name: /confirmar transferência/i }));
    await expect(await dialog.findByRole("alert")).toHaveTextContent("Não foi possível transferir o projeto.");
  },
};

let signupInvitations: ProjectPendingInvitation[] = [];
const signupInvite = fn((_slug: string, email: string, role: ProjectPendingInvitation["role"]) => {
  signupInvitations = [{
    id: "signup", kind: "signup", recipient: email, role, createdAt: otherMember.addedAt,
  }];
  return Promise.resolve({ status: "awaiting-signup" as const, emailSent: true });
});

export const InviteNewAdmin: Story = {
  args: {
    services: {
      ...services,
      inviteProjectMember: signupInvite,
      getProjectPendingInvitations: () => Promise.resolve(signupInvitations),
    },
  },
  beforeEach: () => { signupInvitations = []; },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.type(await canvas.findByLabelText("E-mail"), "carla@example.com");
    await userEvent.selectOptions(canvas.getByLabelText("Papel", { exact: true }), "admin");
    await userEvent.click(canvas.getByRole("button", { name: "Convidar" }));
    await expect(signupInvite).toHaveBeenCalledWith("bloco-exemplo", "carla@example.com", "admin");
    await expect(await canvas.findByRole("status")).toHaveTextContent("Convite por e-mail enviado.");
    await expect(await canvas.findByText("Aguardando confirmação da conta")).toBeVisible();
  },
};
