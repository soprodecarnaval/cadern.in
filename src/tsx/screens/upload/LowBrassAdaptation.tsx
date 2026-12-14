// "Adaptar do arranjo de tuba" (016): make bombardino and tuba E♭ parts from the score's tuba part.
import { Checkbox } from "../../atoms/Choice";
import { Select } from "../../atoms/Select";
import { LOW_BRASS_LABELS, type LowBrassChoice, type LowBrassOffer, type LowBrassTarget } from "./lowBrassState";

export type LowBrassHandlers = {
  offer: LowBrassOffer;
  /** The adapted parts are being made. */
  working: boolean;
  /** Why the adapted parts could not be made; the score can still be sent without them. */
  error: string | null;
  onChange: (choice: LowBrassChoice) => void;
};

export function LowBrassAdaptation({ choice, offer, working, error, onChange, disabled = false }: LowBrassHandlers & {
  choice: LowBrassChoice;
  disabled?: boolean;
}) {
  if (!offer.sources.length || !offer.targets.length) {return null;}
  const source = choice.source ?? offer.sources[0].ordinal;
  const toggle = (target: LowBrassTarget, on: boolean) =>
    onChange({ source, targets: offer.targets.filter((candidate) => (candidate === target ? on : choice.targets.includes(candidate))) });
  return (
    <fieldset className="enviar-low-brass" aria-describedby="enviar-low-brass-help" aria-busy={working}>
      <legend>Adaptar do arranjo de tuba</legend>
      <p id="enviar-low-brass-help" className="enviar-hint">
        Cria partes a partir da tuba. As notas fora da extensão do instrumento sobem ou descem uma oitava.
      </p>
      {offer.sources.length > 1 && (
        <div className="enviar-field">
          <label htmlFor="enviar-low-brass-source">Parte de origem</label>
          <Select id="enviar-low-brass-source" value={String(source)} disabled={disabled || working}
            onChange={(event) => onChange({ source: Number(event.target.value), targets: choice.targets })}>
            {offer.sources.map(({ ordinal, name }) => <option key={ordinal} value={ordinal}>{name}</option>)}
          </Select>
        </div>
      )}
      {offer.targets.map((target) => (
        <Checkbox key={target} className="is-block" label={LOW_BRASS_LABELS[target]} checked={choice.targets.includes(target)}
          disabled={disabled || working} onChange={(event) => toggle(target, event.target.checked)} />
      ))}
      {working && <p role="status" className="enviar-hint">Adaptando a tuba…</p>}
      {error && <p role="alert" className="enviar-part-note is-error">{error}</p>}
    </fieldset>
  );
}
