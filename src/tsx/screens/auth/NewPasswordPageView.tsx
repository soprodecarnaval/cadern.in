import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { Button } from "../../atoms/Button";
import { Input } from "../../atoms/Input";
import { Link } from "../../atoms/Link";
import { describeAuthError } from "../../../lib/authMessages";
import {
  MIN_PASSWORD_LENGTH,
  isUnusableResetLink,
  validateNewPassword,
  type NewPasswordErrors,
} from "../../../lib/passwordReset";
import { recoverPasswordPath } from "../../../lib/routes";
import { AuthCard, FieldError } from "./AuthCard";
import { PasswordToggleIcon } from "./PasswordToggleIcon";

export interface NewPasswordPageViewProps {
  /** The link's `oobCode`; null when the link has none. */
  code: string | null;
  verifyResetCode: (code: string) => Promise<string>;
  confirmNewPassword: (code: string, password: string) => Promise<void>;
  onRequestLogin: () => void;
}

type Status =
  | { kind: "checking" }
  | { kind: "unusable" }
  | { kind: "failed"; message: string }
  | { kind: "ready"; email: string }
  | { kind: "done" };

export function NewPasswordPageView({
  code,
  verifyResetCode,
  confirmNewPassword,
  onRequestLogin,
}: NewPasswordPageViewProps) {
  const [status, setStatus] = useState<Status>(
    code ? { kind: "checking" } : { kind: "unusable" },
  );
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [shown, setShown] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<NewPasswordErrors>({});
  const [submitError, setSubmitError] = useState("");
  const [pending, setPending] = useState(false);

  // Callers (useAuth) hand over new functions on every render; checking the
  // link again then would rebuild the form while someone types in it.
  const verifyRef = useRef(verifyResetCode);
  verifyRef.current = verifyResetCode;

  const check = useCallback(async () => {
    if (!code) {
      setStatus({ kind: "unusable" });
      return;
    }
    setStatus({ kind: "checking" });
    try {
      setStatus({ kind: "ready", email: await verifyRef.current(code) });
    } catch (err: unknown) {
      setStatus(
        isUnusableResetLink(err)
          ? { kind: "unusable" }
          : { kind: "failed", message: describeAuthError(err) },
      );
    }
  }, [code]);

  useEffect(() => {
    void check();
  }, [check]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!code) {
      return;
    }
    const errors = validateNewPassword(password, confirmation);
    setFieldErrors(errors);
    setSubmitError("");
    if (errors.password || errors.confirmation) {
      return;
    }
    setPending(true);
    try {
      await confirmNewPassword(code, password);
      setStatus({ kind: "done" });
    } catch (err: unknown) {
      if (isUnusableResetLink(err)) {
        setStatus({ kind: "unusable" });
      } else {
        setSubmitError(describeAuthError(err));
      }
    } finally {
      setPending(false);
    }
  };

  if (status.kind === "checking") {
    return (
      <AuthCard title="Criar nova senha">
        <p role="status">Conferindo o link…</p>
      </AuthCard>
    );
  }

  if (status.kind === "unusable") {
    return (
      <AuthCard title="Este link não vale mais" icon="clock">
        <p>
          O link já foi usado ou passou de 1 hora. Peça um novo para criar sua
          senha.
        </p>
        <div className="ds-auth-actions">
          <Link to={recoverPasswordPath()} variant="primary">
            Pedir novo link
          </Link>
          <Button variant="text" onClick={onRequestLogin}>
            Voltar para entrar
          </Button>
        </div>
      </AuthCard>
    );
  }

  if (status.kind === "failed") {
    return (
      <AuthCard title="Não foi possível abrir o link">
        <div className="alert alert-danger" role="alert">
          {status.message}
        </div>
        <div className="ds-auth-actions">
          <Button onClick={() => void check()}>Tentar de novo</Button>
        </div>
      </AuthCard>
    );
  }

  if (status.kind === "done") {
    return (
      <AuthCard title="Senha alterada" icon="check">
        <p role="status">
          Pronto! Agora é só entrar no cadern.in com a senha nova.
        </p>
        <div className="ds-auth-actions">
          <Button onClick={onRequestLogin}>Entrar</Button>
        </div>
      </AuthCard>
    );
  }

  const fieldType = shown ? "text" : "password";
  return (
    <AuthCard title="Criar nova senha">
      <form
        className="ds-auth-card-body p-0"
        onSubmit={(e) => void handleSubmit(e)}
        noValidate
      >
        <p>
          Para a conta <strong>{status.email}</strong>.
        </p>
        {/* Lets password managers save the new password for this account. */}
        <input
          type="email"
          autoComplete="username"
          value={status.email}
          readOnly
          hidden
        />
        <div className="ds-auth-field">
          <label htmlFor="new-password">Nova senha</label>
          <div className="ds-auth-password">
            <Input
              id="new-password"
              type={fieldType}
              autoComplete="new-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              aria-invalid={fieldErrors.password ? true : undefined}
              aria-describedby={
                fieldErrors.password ? "new-password-error" : "new-password-hint"
              }
              autoFocus
              required
            />
            <Button
              variant="text"
              className="ds-auth-toggle"
              aria-label="Mostrar senha"
              aria-pressed={shown}
              aria-controls="new-password confirm-password"
              onClick={() => setShown((s) => !s)}
            >
              <PasswordToggleIcon shown={shown} />
            </Button>
          </div>
          {fieldErrors.password ? (
            <FieldError id="new-password-error">{fieldErrors.password}</FieldError>
          ) : (
            <span id="new-password-hint" className="ds-auth-hint">
              Pelo menos {MIN_PASSWORD_LENGTH} caracteres.
            </span>
          )}
        </div>
        <div className="ds-auth-field">
          <label htmlFor="confirm-password">Confirmar nova senha</label>
          <Input
            id="confirm-password"
            type={fieldType}
            autoComplete="new-password"
            placeholder="Digite de novo"
            value={confirmation}
            onChange={(e) => setConfirmation(e.target.value)}
            aria-invalid={fieldErrors.confirmation ? true : undefined}
            aria-describedby={
              fieldErrors.confirmation ? "confirm-password-error" : undefined
            }
            required
          />
          {fieldErrors.confirmation && (
            <FieldError id="confirm-password-error">
              {fieldErrors.confirmation}
            </FieldError>
          )}
        </div>
        <div className="ds-auth-actions">
          <Button type="submit" disabled={pending} aria-busy={pending}>
            {pending ? "Salvando…" : "Salvar nova senha"}
          </Button>
        </div>
        {submitError && (
          <div className="alert alert-danger" role="alert">
            {submitError}
          </div>
        )}
      </form>
    </AuthCard>
  );
}
