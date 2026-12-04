import { useEffect } from "react";
import { useLocation } from "react-router-dom";
import { useAuth } from "../../../auth";
import { auth } from "../../../firebase";
import {
  firebaseActionUrl,
  parsePasswordAction,
} from "../../../lib/passwordReset";
import { AuthCard } from "./AuthCard";
import { ConfirmEmailPageView } from "./ConfirmEmailPageView";
import { NewPasswordPageView } from "./NewPasswordPageView";

/**
 * Firebase's email action URL. Password resets and email confirmations are
 * handled here; other actions (email recovery, email change) go back to
 * Firebase's own page, which handled every action before.
 */
export function NewPasswordPage({
  onRequestLogin,
}: {
  onRequestLogin: () => void;
}) {
  const { currentUser, verifyResetCode, confirmNewPassword, confirmEmail } =
    useAuth();
  const { search, hash } = useLocation();
  const action = parsePasswordAction(search, hash);
  const authDomain = auth.app.options.authDomain;

  useEffect(() => {
    if (action.kind === "other" && authDomain) {
      window.location.replace(firebaseActionUrl(authDomain, search));
    }
  }, [action.kind, authDomain, search]);

  if (action.kind === "other") {
    return (
      <AuthCard title="Abrindo o link">
        <p role="status">Só um instante…</p>
      </AuthCard>
    );
  }

  if (action.kind === "verifyEmail") {
    return (
      <ConfirmEmailPageView
        code={action.code}
        confirmEmail={confirmEmail}
        signedIn={currentUser !== null}
        onRequestLogin={onRequestLogin}
      />
    );
  }

  return (
    <NewPasswordPageView
      code={action.kind === "reset" ? action.code : null}
      verifyResetCode={verifyResetCode}
      confirmNewPassword={confirmNewPassword}
      onRequestLogin={onRequestLogin}
    />
  );
}
