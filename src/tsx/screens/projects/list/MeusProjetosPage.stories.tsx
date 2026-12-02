import type { Meta, StoryObj } from "@storybook/react";
import { expect, within } from "@storybook/test";
import { MeusProjetosPageView } from "./MeusProjetosPageView";
import { pending, services, user } from "../../../../../.storybook/fixtures/screens";

const meta = {
  title: "Screens/MeusProjetosPage",
  component: MeusProjetosPageView,
  parameters: { route: "/projetos", routePath: "/projetos" },
  args: { services, currentUser: user },
} satisfies Meta<typeof MeusProjetosPageView>;
export default meta;
type Story = StoryObj<typeof MeusProjetosPageView>;

export const Populated: Story = {
  play: async ({ canvasElement }) => {
    await expect((await within(canvasElement).findAllByText(/^1 caderninho · \d+ partituras?$/))[0]).toBeVisible();
  },
};
export const SignedOut: Story = { args: { currentUser: null } };
export const Loading: Story = {
  args: { services: { ...services, getUserMemberProjects: () => pending() } },
};
export const Empty: Story = {
  args: {
    services: { ...services, getUserMemberProjects: () => Promise.resolve([]) },
  },
};
export const Reviewer: Story = {
  args: {
    services: { ...services, getMemberRole: () => Promise.resolve("reviewer") },
  },
};
