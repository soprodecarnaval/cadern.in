import { useId, useState, type FormEvent } from "react";
import { Form } from "react-bootstrap";
import {
  FEEDBACK_KINDS,
  feedbackDetails,
  feedbackMailto,
  type FeedbackContext,
  type FeedbackKind,
} from "../../../lib/feedbackReport";
import { Button } from "../../atoms/Button";
import { Checkbox, Radio } from "../../atoms/Choice";
import { Input } from "../../atoms/Input";
import { Modal } from "../../atoms/Modal";
import { TextArea } from "../../atoms/TextArea";
import "./FeedbackModal.css";

/**
 * "Reportar" from the footer: an error, a suggestion or a compliment,
 * written here and sent from the person's own email app (`onSend` gets the
 * `mailto:` link). The page and recent errors go along, shown before
 * sending, unless the person unchecks them.
 */
export function FeedbackModalView({ show, to, defaultEmail, context, onSend, onHide }: {
  show: boolean;
  to: string;
  /** The signed-in account's, to start with. */
  defaultEmail: string;
  /** Read when the dialog opens. */
  context: FeedbackContext;
  onSend: (mailto: string) => void;
  onHide: () => void;
}) {
  const id = useId();
  const [kind, setKind] = useState<FeedbackKind>("erro");
  const [message, setMessage] = useState("");
  const [email, setEmail] = useState(defaultEmail);
  const [includeDetails, setIncludeDetails] = useState(true);
  const [sent, setSent] = useState(false);

  const send = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!message.trim()) {return;}
    onSend(feedbackMailto({ to, kind, message, email, context: includeDetails ? context : null }));
    setSent(true);
  };

  return (
    <Modal show={show} onHide={onHide} aria-labelledby={`${id}-title`} centered>
      <Form onSubmit={send}>
        <Modal.Header closeButton closeLabel="Fechar">
          <Modal.Title id={`${id}-title`}>Reportar erro, sugestão ou elogio</Modal.Title>
        </Modal.Header>
        <Modal.Body className="feedback-body">
          {sent ? (
            <p role="status" className="mb-0">
              Abrimos o seu aplicativo de email com a mensagem para {to}. É só
              enviar por lá. Se nada abriu, escreva direto para esse endereço.
            </p>
          ) : <>
            <fieldset>
              <legend className="fs-6 fw-bold">O que você quer contar?</legend>
              <div className="d-flex flex-wrap gap-3">
                {(Object.keys(FEEDBACK_KINDS) as FeedbackKind[]).map((value) => (
                  <Radio key={value} name={`${id}-kind`} label={FEEDBACK_KINDS[value]}
                    checked={kind === value} onChange={() => setKind(value)} />
                ))}
              </div>
            </fieldset>
            <label className="feedback-field">
              <span className="fw-bold">Mensagem</span>
              <TextArea rows={5} required value={message} onChange={(e) => setMessage(e.target.value)}
                placeholder={kind === "erro" ? "O que aconteceu? O que você esperava?" : "Conte para a gente"} />
            </label>
            <label className="feedback-field">
              <span className="fw-bold">Seu email (opcional, para respondermos)</span>
              <Input type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
            </label>
            <Checkbox id={`${id}-details`} label="Incluir a página e os erros recentes"
              checked={includeDetails} onChange={(e) => setIncludeDetails(e.target.checked)} />
            {includeDetails && (
              <pre className="feedback-details" aria-label="Detalhes técnicos" tabIndex={0}>
                {feedbackDetails(context)}
              </pre>
            )}
          </>}
        </Modal.Body>
        <Modal.Footer>
          {sent ? (
            <Button onClick={onHide}>Fechar</Button>
          ) : <>
            <Button variant="secondary" onClick={onHide}>Cancelar</Button>
            <Button type="submit" disabled={!message.trim()}>Abrir no email</Button>
          </>}
        </Modal.Footer>
      </Form>
    </Modal>
  );
}
