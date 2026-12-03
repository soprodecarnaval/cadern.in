import { useEffect, useRef, useState } from "react";
import { Tab, Tabs } from "react-bootstrap";
import type { User } from "firebase/auth";
import { GoogleLinkRequiredError } from "../../../lib/googleLinkRequiredError";
import { Button } from "../../atoms/Button";
import { Input } from "../../atoms/Input";
import { Link } from "../../atoms/Link";
import { Modal } from "../../atoms/Modal";
import { describeAuthError } from "../../../lib/authMessages";
import { recoverPasswordPath } from "../../../lib/routes";
import type { RecoverPasswordState } from "./RecoverPasswordPage";

export interface AuthModalViewProps {
  login: (email: string, password: string) => Promise<void>;
  register: (
    email: string,
    password: string,
    displayName: string,
  ) => Promise<void>;
  pendingUser: User | null;
  resendVerificationEmail: () => Promise<void>;
  refreshVerificationStatus: () => Promise<void>;
  signInWithGoogle: () => Promise<void>;
  logout: () => Promise<void>;
  show: boolean;
  onHide: () => void;
}

export function AuthModalView({
  show,
  onHide,
  login,
  register,
  pendingUser,
  resendVerificationEmail,
  refreshVerificationStatus,
  signInWithGoogle,
  logout,
}: AuthModalViewProps) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [error, setError] = useState("");
  const [tab, setTab] = useState<string>("login");

  const [resendSent, setResendSent] = useState(false);
  const [resendPending, setResendPending] = useState(false);
  const [resendCountdown, setResendCountdown] = useState(0);
  const resendCountdownRef = useRef<ReturnType<typeof setInterval> | null>(
    null,
  );
  const [verifyError, setVerifyError] = useState("");
  const [refreshPending, setRefreshPending] = useState(false);

  const [googlePending, setGooglePending] = useState(false);
  const [linkRequest, setLinkRequest] = useState<GoogleLinkRequiredError | null>(
    null,
  );
  const [linkPassword, setLinkPassword] = useState("");
  const [linkPending, setLinkPending] = useState(false);
  const [linkError, setLinkError] = useState("");

  useEffect(() => {
    return () => {
      if (resendCountdownRef.current) {
        clearInterval(resendCountdownRef.current);
      }
    };
  }, []);

  const handleHide = () => {
    setError("");
    setEmail("");
    setPassword("");
    setDisplayName("");
    onHide();
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    try {
      await login(email, password);
      handleHide();
    } catch (err: unknown) {
      setError(describeAuthError(err));
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    try {
      await register(email, password, displayName);
    } catch (err: unknown) {
      setError(describeAuthError(err));
    }
  };

  const startResendCountdown = () => {
    setResendCountdown(90);
    resendCountdownRef.current = setInterval(() => {
      setResendCountdown((n) => {
        if (n <= 1) {
          clearInterval(resendCountdownRef.current!);
          resendCountdownRef.current = null;
          return 0;
        }
        return n - 1;
      });
    }, 1000);
  };

  const handleResendVerification = async () => {
    setVerifyError("");
    setResendPending(true);
    try {
      await resendVerificationEmail();
      setResendSent(true);
      startResendCountdown();
    } catch (err: unknown) {
      setVerifyError(describeAuthError(err));
    } finally {
      setResendPending(false);
    }
  };

  const handleRefreshVerification = async () => {
    setVerifyError("");
    setRefreshPending(true);
    try {
      await refreshVerificationStatus();
    } catch (err: unknown) {
      setVerifyError(describeAuthError(err));
    } finally {
      setRefreshPending(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setError("");
    setGooglePending(true);
    try {
      await signInWithGoogle();
      handleHide();
    } catch (err: unknown) {
      if (err instanceof GoogleLinkRequiredError) {
        setLinkRequest(err);
      } else {
        setError(describeAuthError(err));
      }
    } finally {
      setGooglePending(false);
    }
  };

  const handleLinkSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!linkRequest) {
      return;
    }
    setLinkError("");
    setLinkPending(true);
    try {
      await linkRequest.link(linkPassword);
      setLinkRequest(null);
      setLinkPassword("");
      handleHide();
    } catch (err: unknown) {
      setLinkError(describeAuthError(err));
    } finally {
      setLinkPending(false);
    }
  };

  if (linkRequest) {
    return (
      <Modal show={show} onHide={onHide}>
        <Modal.Header closeButton>
          <Modal.Title>Conectar conta Google</Modal.Title>
        </Modal.Header>
        <Modal.Body>
          <p>{linkRequest.message}</p>
          <form onSubmit={(val) => void handleLinkSubmit(val)}>
            <div className="mb-3">
              <Input
                placeholder="Senha"
                aria-label="Senha"
                type="password"
                value={linkPassword}
                onChange={(e) => setLinkPassword(e.target.value)}
                autoFocus
                required
              />
            </div>
            <div className="d-flex align-items-center gap-3">
              <Button
                type="submit"
                disabled={linkPending}
              >
                Conectar
              </Button>
              <Button
                type="button"
                variant="text"
                className="p-0"
                onClick={() => {
                  setLinkRequest(null);
                  setLinkPassword("");
                  setLinkError("");
                }}
              >
                Cancelar
              </Button>
            </div>
          </form>
          {linkError && (
            <div className="alert alert-danger mt-3" role="alert">
              {linkError}
            </div>
          )}
        </Modal.Body>
      </Modal>
    );
  }

  if (pendingUser) {
    return (
      <Modal show={show} onHide={onHide}>
        <Modal.Header closeButton>
          <Modal.Title>Verifique seu email</Modal.Title>
        </Modal.Header>
        <Modal.Body>
          <p>
            Enviamos um link de confirmação para{" "}
            <strong>{pendingUser.email}</strong>. Clique no link e depois
            volte aqui.
          </p>
          <div className="d-flex align-items-center gap-3">
            <Button
              type="button"
              onClick={() => void handleRefreshVerification()}
              disabled={refreshPending}
            >
              Já verifiquei
            </Button>
            <Button
              type="button"
              variant="text"
              className="p-0"
              onClick={() => void handleResendVerification()}
              disabled={resendPending || resendCountdown > 0}
            >
              {resendCountdown > 0
                ? `Reenviar email (${resendCountdown}s)`
                : "Reenviar email"}
            </Button>
          </div>
          <Button
            type="button"
            variant="text"
            className="p-0 mt-3"
            onClick={() => void logout()}
          >
            Usar outra conta
          </Button>
          {resendSent && (
            <div className="alert alert-success mt-3" role="alert">
              Email reenviado!
            </div>
          )}
          {verifyError && (
            <div className="alert alert-danger mt-3" role="alert">
              {verifyError}
            </div>
          )}
        </Modal.Body>
      </Modal>
    );
  }

  return (
    <Modal show={show} onHide={handleHide}>
      <Modal.Header closeButton>
        <Modal.Title>Conta</Modal.Title>
      </Modal.Header>
      <Modal.Body>
        <Tabs
          activeKey={tab}
          onSelect={(k) => {
            setTab(k ?? "login");
            setError("");
          }}
          className="mb-3"
        >
          <Tab eventKey="login" title="Entrar">
            <form onSubmit={(val) => void handleLogin(val)}>
              <div className="mb-3">
                <Input
                  placeholder="Email"
                  aria-label="Email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                />
              </div>
              <div className="mb-3">
                <Input
                  placeholder="Senha"
                  aria-label="Senha"
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                />
              </div>
              <div className="d-flex align-items-center gap-3">
                <Button type="submit">
                  Entrar
                </Button>
                <Link
                  to={recoverPasswordPath()}
                  state={{ email } satisfies RecoverPasswordState}
                  variant="text"
                  className="p-0"
                  onClick={handleHide}
                >
                  Esqueci a senha
                </Link>
              </div>
            </form>
          </Tab>
          <Tab eventKey="register" title="Criar conta">
            <form onSubmit={(val) => void handleRegister(val)}>
              <div className="mb-3">
                <Input
                  placeholder="Nome"
                  aria-label="Nome"
                  type="text"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  required
                />
              </div>
              <div className="mb-3">
                <Input
                  placeholder="Email"
                  aria-label="Email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                />
              </div>
              <div className="mb-3">
                <Input
                  placeholder="Senha"
                  aria-label="Senha"
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                />
              </div>
              <Button type="submit">
                Criar conta
              </Button>
            </form>
          </Tab>
        </Tabs>
        <Button
          type="button"
          variant="secondary"
          className="w-100 mt-2"
          onClick={() => void handleGoogleSignIn()}
          disabled={googlePending}
        >
          Continuar com Google
        </Button>
        {error && (
          <div className="alert alert-danger mt-2" role="alert">
            {error}
          </div>
        )}
      </Modal.Body>
    </Modal>
  );
}
