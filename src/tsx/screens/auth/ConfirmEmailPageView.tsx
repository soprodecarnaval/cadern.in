import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "../../atoms/Button";
import { Link } from "../../atoms/Link";
import { describeAuthError } from "../../../lib/authMessages";
import { isUnusableResetLink } from "../../../lib/passwordReset";
import { ROUTE_PATTERNS } from "../../../lib/routes";
import { AuthCard } from "./AuthCard";

export interface ConfirmEmailPageViewProps {
  /** The link's `oobCode`. */
  code: string;
  confirmEmail: (code: string) => Promise<string>;
  /** True once the confirmed account is signed in in this browser. */
  signedIn: boolean;
  onRequestLogin: () => void;
}

type Status =
  | { kind: "checking" }
  | { kind: "unusable" }
  | { kind: "failed"; message: string }
  | { kind: "done"; email: string };

/** Where an email confirmation link lands. */
export function ConfirmEmailPageView({
  code,
  confirmEmail,
  signedIn,
  onRequestLogin,
}: ConfirmEmailPageViewProps) {
  const [status, setStatus] = useState<Status>({ kind: "checking" });

  // A code works once, so the request is shared by every run of the effect
  // (StrictMode runs it twice) and only "Tentar de novo" sends a new one.
  const confirmRef = useRef(confirmEmail);
  confirmRef.current = confirmEmail;
  const attempt = useRef<{ code: string; result: Promise<string> } | null>(
    null,
  );

  const confirm = useCallback(
    async (retry: boolean) => {
      if (retry || attempt.current?.code !== code) {
        attempt.current = { code, result: confirmRef.current(code) };
      }
      const { result } = attempt.current;
      setStatus({ kind: "checking" });
      try {
        const email = await result;
        if (attempt.current?.result === result) {
          setStatus({ kind: "done", email });
        }
      } catch (err: unknown) {
        if (attempt.current?.result === result) {
          setStatus(
            isUnusableResetLink(err)
              ? { kind: "unusable" }
              : { kind: "failed", message: describeAuthError(err) },
          );
        }
      }
    },
    [code],
  );

  useEffect(() => {
    void confirm(false);
  }, [confirm]);

  if (status.kind === "checking") {
    return (
      <AuthCard title="Confirmar email">
        <p role="status">Confirmando seu email…</p>
      </AuthCard>
    );
  }

  if (status.kind === "unusable") {
    return (
      <AuthCard title="Este link não vale mais" icon="clock">
        <p>O link de confirmação já foi usado ou expirou.</p>
        <p>
          Se você já confirmou seu email, é só entrar. Se não, entre com seu
          email e senha e toque em <strong>Reenviar email</strong> para receber
          um link novo.
        </p>
        <div className="ds-auth-actions">
          <Button onClick={onRequestLogin}>Entrar</Button>
        </div>
      </AuthCard>
    );
  }

  if (status.kind === "failed") {
    return (
      <AuthCard title="Não foi possível confirmar">
        <div className="alert alert-danger" role="alert">
          {status.message}
        </div>
        <div className="ds-auth-actions">
          <Button onClick={() => void confirm(true)}>Tentar de novo</Button>
        </div>
      </AuthCard>
    );
  }

  return (
    <AuthCard title="Email confirmado" icon="check">
      <p role="status">
        Pronto! A conta de <strong>{status.email}</strong> está ativa.
      </p>
      <p className="ds-auth-hint">
        Deixou o cadern.in aberto em outra aba? Volte lá e clique em{" "}
        <strong>Já verifiquei</strong>.
      </p>
      <div className="ds-auth-actions">
        {signedIn ? (
          <Link to={ROUTE_PATTERNS.home} variant="primary">
            Ir para o cadern.in
          </Link>
        ) : (
          <Button onClick={onRequestLogin}>Entrar no cadern.in</Button>
        )}
      </div>
    </AuthCard>
  );
}
