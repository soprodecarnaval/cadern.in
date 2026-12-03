import { forwardRef } from "react";
import { Button } from "../../atoms/Button";
import "./ConsentBanner.css";

/**
 * Asks whether the site may measure the visit (LGPD). Not a modal: the page
 * stays usable, and nothing is measured until the visitor accepts.
 */
export const ConsentBannerView = forwardRef<
  HTMLElement,
  { onAccept: () => void; onDecline: () => void }
>(function ConsentBannerView({ onAccept, onDecline }, ref) {
  return (
    <section
      ref={ref}
      className="consent-banner"
      aria-labelledby="consent-banner-title"
      tabIndex={-1}
      data-analytics-ignore
    >
      <div className="consent-banner-inner">
        <div className="consent-banner-text">
          <h2 id="consent-banner-title">Podemos medir sua visita?</h2>
          <p>
            Usamos o Google Analytics (Firebase) para saber quais páginas e
            botões são usados e melhorar o cadern.in. Não usamos os dados para
            publicidade. Você pode mudar sua escolha no rodapé, em
            “Privacidade”.
          </p>
        </div>
        <div className="consent-banner-actions">
          <Button variant="secondary" onClick={onDecline}>
            Recusar
          </Button>
          <Button onClick={onAccept}>Aceitar</Button>
        </div>
      </div>
    </section>
  );
});
