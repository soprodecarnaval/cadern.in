import type { Meta, StoryObj } from "@storybook/react";
import { fn, userEvent, within, expect } from "@storybook/test";
import { FirebaseError } from "firebase/app";
import { NewPasswordPageView } from "./NewPasswordPageView";

const meta = {
  title: "Screens/NewPasswordPage",
  component: NewPasswordPageView,
  args: {
    code: "fixture-code",
    verifyResetCode: fn(() => Promise.resolve("designer@example.test")),
    confirmNewPassword: fn(() => Promise.resolve()),
    onRequestLogin: fn(),
  },
} satisfies Meta<typeof NewPasswordPageView>;
export default meta;
type Story = StoryObj<typeof meta>;

async function fill(canvasElement: HTMLElement, password: string, confirmation: string) {
  const canvas = within(canvasElement);
  await userEvent.type(await canvas.findByLabelText("Nova senha"), password);
  await userEvent.type(canvas.getByLabelText("Confirmar nova senha"), confirmation);
  await userEvent.click(canvas.getByRole("button", { name: "Salvar nova senha" }));
  return canvas;
}

export const Default: Story = {};

export const Checking: Story = {
  args: { verifyResetCode: fn(() => new Promise<string>(() => undefined)) },
};

export const ShowPassword: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const field = await canvas.findByLabelText("Nova senha");
    await userEvent.type(field, "carnaval2027");
    const toggle = canvas.getByRole("button", { name: "Mostrar senha" });
    await expect(toggle).toHaveAttribute("aria-pressed", "false");
    await userEvent.click(toggle);
    await expect(field).toHaveAttribute("type", "text");
    await expect(toggle).toHaveAttribute("aria-pressed", "true");
  },
};

export const InvalidFields: Story = {
  play: async ({ args, canvasElement }) => {
    const canvas = await fill(canvasElement, "bloco", "bloko");
    await expect(canvas.getByLabelText("Nova senha")).toHaveAccessibleDescription(
      "A senha precisa ter pelo menos 6 caracteres.",
    );
    await expect(
      canvas.getByLabelText("Confirmar nova senha"),
    ).toHaveAccessibleDescription("As duas senhas não são iguais.");
    await expect(args.confirmNewPassword).not.toHaveBeenCalled();
  },
};

export const Saving: Story = {
  args: { confirmNewPassword: fn(() => new Promise<void>(() => undefined)) },
  play: async ({ canvasElement }) => {
    const canvas = await fill(canvasElement, "carnaval2027", "carnaval2027");
    await expect(
      await canvas.findByRole("button", { name: "Salvando…" }),
    ).toBeDisabled();
  },
};

export const Changed: Story = {
  play: async ({ args, canvasElement }) => {
    const canvas = await fill(canvasElement, "carnaval2027", "carnaval2027");
    await expect(
      await canvas.findByRole("heading", { name: "Senha alterada" }),
    ).toBeVisible();
    await expect(args.confirmNewPassword).toHaveBeenCalledWith(
      "fixture-code",
      "carnaval2027",
    );
    await userEvent.click(canvas.getByRole("button", { name: "Entrar" }));
    await expect(args.onRequestLogin).toHaveBeenCalled();
  },
};

export const WeakPassword: Story = {
  args: {
    confirmNewPassword: fn(() =>
      Promise.reject(new FirebaseError("auth/weak-password", "weak")),
    ),
  },
  play: async ({ canvasElement }) => {
    const canvas = await fill(canvasElement, "123456", "123456");
    await expect(await canvas.findByRole("alert")).toHaveTextContent(
      "Escolha uma senha mais forte",
    );
  },
};

export const ExpiredLink: Story = {
  args: {
    verifyResetCode: fn(() =>
      Promise.reject(new FirebaseError("auth/expired-action-code", "expired")),
    ),
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      await canvas.findByRole("link", { name: "Pedir novo link" }),
    ).toHaveAttribute("href", "/recuperar-senha");
  },
};

export const MissingCode: Story = {
  args: { code: null },
};

export const CheckFailed: Story = {
  args: {
    verifyResetCode: fn(() =>
      Promise.reject(new FirebaseError("auth/network-request-failed", "offline")),
    ),
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByRole("alert")).toHaveTextContent("Sem conexão");
    await expect(
      canvas.getByRole("button", { name: "Tentar de novo" }),
    ).toBeVisible();
  },
};
