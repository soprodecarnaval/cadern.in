import { useEffect, useState, type FormEvent } from "react";
import { FirebaseError } from "firebase/app";
import { Button } from "../../atoms/Button";
import { Input } from "../../atoms/Input";
import { describeAuthError } from "../../../lib/authMessages";
import { AuthCard } from "./AuthCard";

/** Seconds before the same email can be asked for again. */
export const RESEND_WAIT_SECONDS = 90;

export interface RecoverPasswordPageViewProps {
  initialEmail?: string;
  resetPassword: (email: string) => Promise<void>;
  onRequestLogin: () => void;
}

export function RecoverPasswordPageView({
  initialEmail = "",
  resetPassword,
  onRequestLogin,
}: RecoverPasswordPageViewProps) {
  const [email, setEmail] = useState(initialEmail);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [wait, setWait] = useState(0);

  useEffect(() => {
    if (wait <= 0) {
      return;
    }
    const timer = setTimeout(() => setWait((n) => n - 1), 1000);
    return () => clearTimeout(timer);
  }, [wait]);

  const send = async (address: string) => {
    setError("");
    setPending(true);
    try {
      await resetPassword(address);
      setSentTo(address);
      setWait(RESEND_WAIT_SECONDS);
    } catch (err: unknown) {
      // The sent screen never says whether the account exists, so a missing
      // account looks the same as a sent email.
      if (err instanceof FirebaseError && err.code === "auth/user-not-found") {
        setSentTo(address);
        setWait(RESEND_WAIT_SECONDS);
      } else {
        setError(describeAuthError(err));
      }
    } finally {
      setPending(false);
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void send(email.trim());
  };

  if (sentTo !== null) {
    return (
      <AuthCard title="Confira seu email" icon="mail">
        <p>
          Se existir uma conta com <strong>{sentTo}</strong>, você vai receber
          um link para criar uma senha nova. O link vale por 1 hora.
        </p>
        <p className="ds-auth-note">
          Não chegou? Olhe as pastas de spam e promoções antes de pedir de novo.
        </p>
        <div className="ds-auth-actions">
          <Button
            variant="text"
            onClick={() => void send(sentTo)}
            disabled={pending || wait > 0}
            aria-busy={pending}
          >
            {wait > 0 ? `Reenviar email (${wait}s)` : "Reenviar email"}
          </Button>
          <Button
            variant="text"
            onClick={() => {
              setSentTo(null);
              setError("");
            }}
          >
            Usar outro email
          </Button>
        </div>
        {error && (
          <div className="alert alert-danger" role="alert">
            {error}
          </div>
        )}
        <div role="status" className="visually-hidden">
          Email de recuperação enviado.
        </div>
      </AuthCard>
    );
  }

  return (
    <AuthCard title="Recuperar senha">
      <form className="ds-auth-card-body p-0" onSubmit={handleSubmit}>
        <p>
          Digite o email da sua conta. Vamos mandar um link para você criar uma
          senha nova.
        </p>
        <div className="ds-auth-field">
          <label htmlFor="recover-email">Email</label>
          <Input
            id="recover-email"
            type="email"
            autoComplete="email"
            placeholder="voce@exemplo.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            autoFocus
            required
          />
        </div>
        <div className="ds-auth-actions">
          <Button type="submit" disabled={pending} aria-busy={pending}>
            {pending ? "Enviando…" : "Enviar link"}
          </Button>
          <Button variant="text" onClick={onRequestLogin}>
            Voltar para entrar
          </Button>
        </div>
        {error && (
          <div className="alert alert-danger" role="alert">
            {error}
          </div>
        )}
      </form>
    </AuthCard>
  );
}
