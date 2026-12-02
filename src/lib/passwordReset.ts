import { FirebaseError } from "firebase/app";

/** Firebase's own minimum; the server rejects anything shorter. */
export const MIN_PASSWORD_LENGTH = 6;

export interface NewPasswordErrors {
  password?: string;
  confirmation?: string;
}

export function validateNewPassword(
  password: string,
  confirmation: string,
): NewPasswordErrors {
  const errors: NewPasswordErrors = {};
  if (password.length < MIN_PASSWORD_LENGTH) {
    errors.password = `A senha precisa ter pelo menos ${MIN_PASSWORD_LENGTH} caracteres.`;
  }
  if (confirmation !== password) {
    errors.confirmation = "As duas senhas não são iguais.";
  }
  return errors;
}

export type PasswordAction =
  | { kind: "reset"; code: string }
  | { kind: "verifyEmail"; code: string }
  /** Other Firebase email actions (recoverEmail, verifyAndChangeEmail…). */
  | { kind: "other" }
  | { kind: "invalid" };

/**
 * Reads Firebase's email action query (`?mode=…&oobCode=…`). Once the
 * template's action URL points at this app, every email action arrives here,
 * not only password resets.
 */
export function parsePasswordAction(search: string): PasswordAction {
  const params = new URLSearchParams(search);
  const mode = params.get("mode");
  const code = params.get("oobCode");
  if (!mode || !code) {
    return { kind: "invalid" };
  }
  if (mode === "resetPassword") {
    return { kind: "reset", code };
  }
  if (mode === "verifyEmail") {
    return { kind: "verifyEmail", code };
  }
  return { kind: "other" };
}

/** Firebase's hosted handler, which still serves the actions we don't. */
export function firebaseActionUrl(authDomain: string, search: string): string {
  return `https://${authDomain}/__/auth/action${search}`;
}

/** The link was already used, has expired or was mangled. */
export function isUnusableResetLink(error: unknown): boolean {
  return (
    error instanceof FirebaseError &&
    (error.code === "auth/expired-action-code" ||
      error.code === "auth/invalid-action-code")
  );
}
