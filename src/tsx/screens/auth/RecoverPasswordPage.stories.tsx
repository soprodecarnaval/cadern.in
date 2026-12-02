import type { Meta, StoryObj } from "@storybook/react";
import { fn, userEvent, within, expect } from "@storybook/test";
import { FirebaseError } from "firebase/app";
import { RecoverPasswordPageView } from "./RecoverPasswordPageView";

const meta = {
  title: "Screens/RecoverPasswordPage",
  component: RecoverPasswordPageView,
  args: {
    initialEmail: "",
    resetPassword: fn(() => Promise.resolve()),
    onRequestLogin: fn(),
  },
} satisfies Meta<typeof RecoverPasswordPageView>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const FromLogin: Story = {
  args: { initialEmail: "designer@example.test" },
};

export const Sending: Story = {
  args: {
    initialEmail: "designer@example.test",
    resetPassword: fn(() => new Promise<void>(() => undefined)),
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole("button", { name: "Enviar link" }));
    await expect(
      await canvas.findByRole("button", { name: "Enviando…" }),
    ).toBeDisabled();
  },
};

export const Sent: Story = {
  args: { initialEmail: "designer@example.test" },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole("button", { name: "Enviar link" }));
    await expect(
      await canvas.findByRole("heading", { name: "Confira seu email" }),
    ).toBeVisible();
    await expect(args.resetPassword).toHaveBeenCalledWith("designer@example.test");
    await expect(
      canvas.getByRole("button", { name: /Reenviar email \(\d+s\)/ }),
    ).toBeDisabled();
  },
};

/** A missing account looks the same as a sent email. */
export const UnknownAccount: Story = {
  args: {
    initialEmail: "nobody@example.test",
    resetPassword: fn(() =>
      Promise.reject(new FirebaseError("auth/user-not-found", "missing")),
    ),
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole("button", { name: "Enviar link" }));
    await expect(
      await canvas.findByRole("heading", { name: "Confira seu email" }),
    ).toBeVisible();
  },
};

export const SendError: Story = {
  args: {
    initialEmail: "designer@example.test",
    resetPassword: fn(() =>
      Promise.reject(new FirebaseError("auth/network-request-failed", "offline")),
    ),
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole("button", { name: "Enviar link" }));
    await expect(await canvas.findByRole("alert")).toHaveTextContent(
      "Sem conexão. Verifique sua internet e tente de novo.",
    );
  },
};

export const BackToLogin: Story = {
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      canvas.getByRole("button", { name: "Voltar para entrar" }),
    );
    await expect(args.onRequestLogin).toHaveBeenCalled();
  },
};
