import type { Meta, StoryObj } from "@storybook/react";
import { expect, fn, userEvent, within } from "@storybook/test";
import { ConsentBannerView } from "./ConsentBannerView";

const meta = {
  title: "Components/ConsentBanner",
  component: ConsentBannerView,
  args: {
    tools: ["o Google Analytics (Firebase)", "o Cloudflare Web Analytics"],
    onAccept: fn(),
    onDecline: fn(),
  },
} satisfies Meta<typeof ConsentBannerView>;
export default meta;
type Story = StoryObj<typeof ConsentBannerView>;

export const Default: Story = {};
export const FirebaseOnly: Story = {
  args: { tools: ["o Google Analytics (Firebase)"] },
};
export const Accept: Story = {
  play: async ({ canvasElement, args }) => {
    await userEvent.click(
      within(canvasElement).getByRole("button", { name: "Aceitar" }),
    );
    await expect(args.onAccept).toHaveBeenCalledOnce();
    await expect(args.onDecline).not.toHaveBeenCalled();
  },
};
export const Decline: Story = {
  play: async ({ canvasElement, args }) => {
    await userEvent.click(
      within(canvasElement).getByRole("button", { name: "Recusar" }),
    );
    await expect(args.onDecline).toHaveBeenCalledOnce();
    await expect(args.onAccept).not.toHaveBeenCalled();
  },
};
