// The errors this tab has seen since it opened, for "Reportar" in the footer:
// uncaught errors, rejected promises and console.error calls. Kept only in
// memory; nothing is sent unless the person sends the report themselves.

export type LoggedError = { at: Date; message: string };

/** How many are kept: the most recent ones. */
const MAX_ERRORS = 20;
/** Characters kept from each one. */
const MAX_LENGTH = 500;

/** A readable line for anything thrown or logged. */
export function describeError(value: unknown): string {
  if (value instanceof Error) {
    // The first stack frame says where; the rest is mostly framework.
    const frame = value.stack?.split("\n").find((line) => line.trim().startsWith("at "))?.trim();
    return [`${value.name}: ${value.message}`, frame].filter(Boolean).join(" ");
  }
  if (typeof value === "string") {return value;}
  try {
    return JSON.stringify(value) ?? String(value);
  } catch {
    return String(value);
  }
}

export function createErrorLog(max = MAX_ERRORS) {
  const entries: LoggedError[] = [];
  return {
    add(message: string, at = new Date()) {
      entries.push({ at, message: message.length > MAX_LENGTH ? `${message.slice(0, MAX_LENGTH)}…` : message });
      if (entries.length > max) {entries.splice(0, entries.length - max);}
    },
    /** Oldest first. */
    list(): LoggedError[] {
      return [...entries];
    },
  };
}

export type ErrorLog = ReturnType<typeof createErrorLog>;

/** The app's log, filled once `installErrorLog` runs at startup. */
export const errorLog = createErrorLog();

/**
 * Records `target`'s uncaught errors and rejections, and `console.error`
 * calls (still printed). Returns a function that undoes it.
 */
export function installErrorLog(
  log: ErrorLog,
  target: Pick<Window, "addEventListener" | "removeEventListener">,
  output: Pick<Console, "error">,
): () => void {
  const onError = (event: Event) => {
    const { error, message } = event as ErrorEvent as { error: unknown; message: string };
    log.add(error === undefined || error === null ? message || "Erro desconhecido" : describeError(error));
  };
  const onRejection = (event: Event) => {
    log.add(`Promessa rejeitada: ${describeError((event as PromiseRejectionEvent).reason)}`);
  };
  const original = output.error;
  output.error = (...args: unknown[]) => {
    log.add(args.map(describeError).join(" "));
    original.apply(output, args);
  };
  target.addEventListener("error", onError);
  target.addEventListener("unhandledrejection", onRejection);
  return () => {
    target.removeEventListener("error", onError);
    target.removeEventListener("unhandledrejection", onRejection);
    output.error = original;
  };
}
