import type { ReactNode } from "react";
import { Page } from "../../atoms/Page";
import "./AuthPage.css";
import { useDocumentTitle } from "../../components/navigation/useDocumentTitle";

export type AuthCardIcon = "mail" | "check" | "clock";

const ICON_PATHS: Record<AuthCardIcon, ReactNode> = {
  mail: (
    <>
      <rect x="3" y="5" width="18" height="14" rx="2" />
      <path d="M3 7l9 6 9-6" />
    </>
  ),
  check: <path d="M5 12.5l4.5 4.5L19 7.5" />,
  clock: (
    <>
      <circle cx="12" cy="13" r="8" />
      <path d="M12 9v4l2.5 2" />
      <path d="M9.5 2.5h5" />
    </>
  ),
};

/** The recovery pages' card: a title bar over a divider, then content. */
export function AuthCard({
  title,
  icon,
  children,
}: {
  title: string;
  icon?: AuthCardIcon;
  children: ReactNode;
}) {
  useDocumentTitle(title);
  return (
    <Page className="ds-auth-page">
      <section className="ds-auth-card" aria-labelledby="auth-card-title">
        <div className="ds-auth-card-header">
          {icon && (
            <span
              className={`ds-auth-card-icon ${icon === "clock" ? "is-neutral" : ""}`}
              aria-hidden="true"
            >
              <svg
                width="22"
                height="22"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth={icon === "check" ? 2.5 : 2}
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                {ICON_PATHS[icon]}
              </svg>
            </span>
          )}
          <h1 id="auth-card-title">{title}</h1>
        </div>
        <div className="ds-auth-card-body">{children}</div>
      </section>
    </Page>
  );
}

/** A field message that shows the problem with an icon, not color alone. */
export function FieldError({ id, children }: { id: string; children: ReactNode }) {
  return (
    <span id={id} className="ds-auth-error">
      <svg
        width="18"
        height="18"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        aria-hidden="true"
      >
        <circle cx="12" cy="12" r="9" />
        <path d="M12 7.5v5.5" />
        <path d="M12 16.5h.01" />
      </svg>
      {children}
    </span>
  );
}
