import { useLocation } from "react-router-dom";
import { useAuth } from "../../../auth";
import { RecoverPasswordPageView } from "./RecoverPasswordPageView";

/** Navigation state the login dialog passes, so the email is kept. */
export interface RecoverPasswordState {
  email?: string;
}

export function RecoverPasswordPage({
  onRequestLogin,
}: {
  onRequestLogin: () => void;
}) {
  const { resetPassword } = useAuth();
  const state = useLocation().state as RecoverPasswordState | null;
  return (
    <RecoverPasswordPageView
      initialEmail={state?.email ?? ""}
      resetPassword={resetPassword}
      onRequestLogin={onRequestLogin}
    />
  );
}
