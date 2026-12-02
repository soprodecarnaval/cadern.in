import type { Meta, StoryObj } from "@storybook/react";
import { fn, userEvent, within, expect } from "@storybook/test";
import { FirebaseError } from "firebase/app";
import { ConfirmEmailPageView } from "./ConfirmEmailPageView";

const meta = {
  title: "Screens/ConfirmEmailPage",
  component: ConfirmEmailPageView,
  args: {
    code: "fixture-code",
    confirmEmail: fn(() => Promise.resolve("designer@example.test")),
    signedIn: false,
    onRequestLogin: fn(),
  },
} satisfies Meta<typeof ConfirmEmailPageView>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Confirmed: Story = {
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      await canvas.findByRole("heading", { name: "Email confirmado" }),
    ).toBeVisible();
    await expect(canvas.getByText("designer@example.test")).toBeVisible();
    await expect(args.confirmEmail).toHaveBeenCalledTimes(1);
    await userEvent.click(
      canvas.getByRole("button", { name: "Entrar no cadern.in" }),
    );
    await expect(args.onRequestLogin).toHaveBeenCalled();
  },
};

export const ConfirmedAndSignedIn: Story = {
  args: { signedIn: true },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      await canvas.findByRole("link", { name: "Ir para o cadern.in" }),
    ).toHaveAttribute("href", "/");
  },
};

export const Checking: Story = {
  args: { confirmEmail: fn(() => new Promise<string>(() => undefined)) },
};

export const UsedOrExpired: Story = {
  args: {
    confirmEmail: fn(() =>
      Promise.reject(new FirebaseError("auth/invalid-action-code", "used")),
    ),
  },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      await canvas.findByRole("heading", { name: "Este link não vale mais" }),
    ).toBeVisible();
    await userEvent.click(canvas.getByRole("button", { name: "Entrar" }));
    await expect(args.onRequestLogin).toHaveBeenCalled();
  },
};

export const NetworkError: Story = {
  args: {
    confirmEmail: fn(() =>
      Promise.reject(new FirebaseError("auth/network-request-failed", "offline")),
    ),
  },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByRole("alert")).toBeVisible();
    await userEvent.click(canvas.getByRole("button", { name: "Tentar de novo" }));
    await expect(args.confirmEmail).toHaveBeenCalledTimes(2);
  },
};
