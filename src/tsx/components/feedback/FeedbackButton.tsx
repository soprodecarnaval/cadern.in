import { useState } from "react";
import { CONTACT_EMAIL } from "../../../lib/contact";
import { errorLog } from "../../../lib/errorLog";
import type { FeedbackContext } from "../../../lib/feedbackReport";
import { FeedbackModalView } from "./FeedbackModalView";

/** The footer's "Reportar": opens the report with this page and its errors. */
export function FeedbackButton({ email }: { email: string | null | undefined }) {
  // Read on opening; each opening starts a fresh form.
  const [context, setContext] = useState<FeedbackContext | null>(null);
  const [opens, setOpens] = useState(0);
  return (
    <>
      <button type="button" onClick={() => {
        setContext({ page: window.location.href, errors: errorLog.list(), userAgent: navigator.userAgent });
        setOpens((n) => n + 1);
      }}>
        Reportar erro ou sugestão
      </button>
      {context && (
        <FeedbackModalView
          key={opens}
          show
          to={CONTACT_EMAIL}
          defaultEmail={email ?? ""}
          context={context}
          onSend={(mailto) => { window.location.href = mailto; }}
          onHide={() => setContext(null)}
        />
      )}
    </>
  );
}
