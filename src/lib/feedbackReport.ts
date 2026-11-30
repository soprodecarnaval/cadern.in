// "Reportar" in the footer (an error, a suggestion or a compliment): the
// message the visitor's email app opens with. Like the About page's form,
// there is no backend; the person sends it from their own email.
import type { LoggedError } from "./errorLog";

export type FeedbackKind = "erro" | "sugestao" | "elogio";

export const FEEDBACK_KINDS: Record<FeedbackKind, string> = {
  erro: "Erro",
  sugestao: "Sugestão",
  elogio: "Elogio",
};

/**
 * Some email apps cut `mailto:` links longer than about 2000 characters:
 * the oldest errors are left out to stay under it. The person's own text is
 * never cut.
 */
export const MAX_MAILTO_LENGTH = 1900;

export type FeedbackContext = {
  /** The page the report was opened on. */
  page: string;
  errors: LoggedError[];
  userAgent: string;
};

/** The technical details, as shown before sending and put in the email. */
export function feedbackDetails({ page, errors, userAgent }: FeedbackContext, omitted = 0): string {
  const lines = [`Página: ${page}`, `Navegador: ${userAgent}`];
  if (errors.length) {
    lines.push(`Erros recentes (${errors.length}${omitted ? `; mais ${omitted} antigos fora deste email` : ""}):`);
    for (const { at, message } of errors) {
      lines.push(`- ${at.toLocaleTimeString("pt-BR")} ${message}`);
    }
  } else {
    lines.push("Erros recentes: nenhum");
  }
  return lines.join("\n");
}

export type FeedbackMessage = {
  to: string;
  kind: FeedbackKind;
  message: string;
  /** For a reply; optional. */
  email: string;
  /** Left out when the person chooses not to send them. */
  context: FeedbackContext | null;
};

const mailto = (to: string, subject: string, body: string) =>
  `mailto:${to}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;

export function feedbackMailto({ to, kind, message, email, context }: FeedbackMessage): string {
  const subject = `cadern.in · ${FEEDBACK_KINDS[kind]}`;
  const head = [message.trim(), email.trim() && `Email para resposta: ${email.trim()}`]
    .filter(Boolean).join("\n\n");
  if (!context) {return mailto(to, subject, head);}
  const withErrors = (errors: LoggedError[]) =>
    mailto(to, subject, `${head}\n\n— Detalhes técnicos —\n${
      feedbackDetails({ ...context, errors }, context.errors.length - errors.length)}`);
  // Most recent errors first to stay; drop the oldest until it fits.
  let errors = context.errors;
  let url = withErrors(errors);
  while (url.length > MAX_MAILTO_LENGTH && errors.length > 1) {
    errors = errors.slice(1);
    url = withErrors(errors);
  }
  return url;
}
