import { Button } from "../../../atoms/Button";
import { Badge } from "../../../atoms/Badge";
import { Checkbox, ChoiceGroup, Radio } from "../../../atoms/Choice";
import { useEffect, useId, useMemo, useState } from "react";
import { Form, OverlayTrigger, Spinner, Tooltip } from "react-bootstrap";
import type { User } from "firebase/auth";
import type {
  SongbookDoc,
  SongbookPrintSettings,
  SongbookRevisionDoc,
} from "../../../../../types/docs";
import type { Instrument } from "../../../../../types/instrument";
import type {
  NumberedSongbookItemViewModel,
  NumberedSongbookScoreViewModel,
} from "../../../../../types/viewModels";
import type { WithId } from "../../../../lib/db";
import { computeInstrumentStats, instrumentFallbacks } from "../../../../lib/pdfGeneration";
import { pirataStatus } from "../../../../lib/pirataStatus";
import { legacyTrumpetPart } from "../../../../lib/trumpetDuplex";
import { getScoreRevision, isSongbookSection } from "../../../../lib/songbook";
import { printSettingsOf, samePrintSettings } from "../../../../lib/songbookPrint";
import { SongbookCoverModal, type CoverChange } from "./SongbookCoverModal";
import { SongbookPrintDialog } from "./SongbookPrintDialog";
import "../../scores/card/ScoreRow.css";
import "./SongbookPrintSettingsSection.css";

const BackPageTooltip = (
  <Tooltip id="back-tooltip">
    Adiciona uma página com o número da música no verso de cada partitura
  </Tooltip>
);

const AntiAssedioTooltip = (
  <Tooltip id="anti-assedio-tooltip">
    Inclui 4 páginas da cartilha anti-assédio após o índice
  </Tooltip>
);

const HelpIcon = ({ tooltip }: { tooltip: JSX.Element }) => (
  <OverlayTrigger placement="right" overlay={tooltip}>
    <span style={{ cursor: "help", marginLeft: "0.5rem", color: "var(--ds-text-secondary)" }}>
      ?
    </span>
  </OverlayTrigger>
);

export type SongbookPrintSettingsServices = {
  saveSongbookPrintSettings: typeof import("../../../../lib/db").saveSongbookPrintSettings;
  saveSongbookCovers: typeof import("../../../../lib/songbookCovers").saveSongbookCovers;
  createCoverPreview: typeof import("../../../../lib/pdfPreview").createSongbookCoverPreview;
};

/**
 * "Configurações de PDF e impressão" (037): covers, fallback instruments, the
 * back-page number and anti-assédio pages, saved with the songbook's version.
 * Imprimir and the readers use what's saved (038); "Imprimir teste" opens
 * Imprimir with the settings as they are here, saved or not.
 * Covers chosen in their dialog wait for Salvar, like everything else here.
 *
 * The draft survives a reload of the songbook (publishing it).
 */
export function SongbookPrintSettingsSectionView({
  currentUser,
  services,
  songbook,
  revision,
  items,
  onSaved,
}: {
  currentUser: User | null;
  services: SongbookPrintSettingsServices;
  songbook: WithId<SongbookDoc>;
  revision: SongbookRevisionDoc;
  items: NumberedSongbookItemViewModel[];
  // After a save: the page reloads the songbook.
  onSaved: () => void;
}) {
  const heading = useId();
  // What was just saved, until the reloaded songbook brings it.
  const [savedPrint, setSavedPrint] = useState<SongbookPrintSettings | null>(null);
  const saved = savedPrint ?? printSettingsOf(revision);
  // Null until something is changed.
  const [changes, setChanges] = useState<SongbookPrintSettings | null>(null);
  const draft = changes ?? saved;
  const setDraft = (change: (d: SongbookPrintSettings) => SongbookPrintSettings) =>
    setChanges((c) => change(c ?? saved));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [coverInstrument, setCoverInstrument] = useState<Instrument | null>(null);
  const [savedCovers, setSavedCovers] = useState<SongbookRevisionDoc["covers"] | null>(null);
  const covers = savedCovers ?? revision.covers;
  // Covers changed and not yet saved, and an URL for each new image.
  const [coverChanges, setCoverChanges] = useState<ReadonlyMap<Instrument, CoverChange>>(new Map());
  const [coverUrls, setCoverUrls] = useState<ReadonlyMap<Instrument, string>>(new Map());
  useEffect(() => {
    const urls = new Map<Instrument, string>();
    for (const [instrument, file] of coverChanges) {
      if (file) {urls.set(instrument, URL.createObjectURL(file));}
    }
    setCoverUrls(urls);
    return () => {
      for (const url of urls.values()) {URL.revokeObjectURL(url);}
    };
  }, [coverChanges]);
  const [testing, setTesting] = useState(false);
  const testSource = useMemo(() => {
    const draftCovers = { ...covers };
    for (const instrument of coverChanges.keys()) {
      const url = coverUrls.get(instrument);
      if (url) {draftCovers[instrument] = { path: "", url };}
      else {delete draftCovers[instrument];}
    }
    return { revision: { covers: draftCovers, print: revision.print }, items };
  }, [covers, coverChanges, coverUrls, revision.print, items]);

  useEffect(() => {
    setSavedCovers(null);
    setSavedPrint(null);
  }, [revision]);

  const scores = useMemo(
    () => items.filter(
      (i): i is NumberedSongbookScoreViewModel => !isSongbookSection(i) && !i.deleted,
    ),
    [items],
  );
  const { stats, totalScores } = useMemo(() => computeInstrumentStats(scores), [scores]);

  const coverOptions = useMemo(() => coverInstrument ? ({
    title: songbook.title,
    instrument: coverInstrument,
    coverImageUrl: covers[coverInstrument]?.url ?? "",
    // The carnival cover and index aren't offered here.
    carnivalMode: false,
  }) : null, [coverInstrument, songbook.title, covers]);

  // The trumpet's back page (029): the old pirata once a pinned song has one, whichever songbook converted it.
  const hasOldPirata = scores.some((item) => legacyTrumpetPart(getScoreRevision(item).parts));
  const awaitingConversion = !hasOldPirata && pirataStatus(revision, items).kind === "pending";
  const trumpetBack = hasOldPirata ? draft.trumpetBack ?? "number" : "number";
  const printDirty = !samePrintSettings(draft, saved);
  const dirty = printDirty || coverChanges.size > 0;
  const toggleFallback = (instrument: Instrument) =>
    setDraft((d) => ({
      ...d,
      fallbacks: d.fallbacks.includes(instrument)
        ? d.fallbacks.filter((f) => f !== instrument)
        : [...d.fallbacks, instrument],
    }));

  const save = async () => {
    if (!currentUser || !dirty || saving) {
      return;
    }
    setSaving(true);
    setError("");
    try {
      if (coverChanges.size > 0) {
        const changed = [...coverChanges];
        // One version for the covers and what else changed.
        setSavedCovers(await services.saveSongbookCovers({
          songbook,
          added: new Map(changed.flatMap(([instrument, file]) => file ? [[instrument, file] as const] : [])),
          removed: changed.flatMap(([instrument, file]) => file ? [] : [instrument]),
          ...(printDirty ? { print: draft } : {}),
          user: currentUser,
        }));
      } else {
        await services.saveSongbookPrintSettings(songbook, draft, currentUser.uid);
      }
      setSavedPrint(draft);
      setChanges(null);
      setCoverChanges(new Map());
      onSaved();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Não foi possível salvar. Tente novamente.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <section className="my-5" aria-labelledby={heading}>
        <h5 id={heading}>Configurações de PDF e impressão</h5>
        <p className="text-muted small">
          Valem para esta versão.
        </p>
        <div className="score-card-list">
          {stats.map(({ instrument, count, countWithFallback }) => {
            const hasCover = coverChanges.has(instrument)
              ? !!coverChanges.get(instrument)
              : !!covers[instrument]?.url;
            const fallback = instrumentFallbacks[instrument];
            const extra = fallback && countWithFallback ? countWithFallback - count : 0;
            const fallbackOn = draft.fallbacks.includes(instrument);
            return (
              <div key={instrument} className="score-card">
                <div className="score-card-row print-settings-row">
                  <span className="score-card-main score-card-title">
                    {instrument.toUpperCase()}
                  </span>
                  <span className="text-muted">
                    ({fallbackOn && countWithFallback ? countWithFallback : count}/{totalScores})
                  </span>
                  {currentUser && (
                    <Button
                      size="sm"
                      variant={hasCover ? "primary" : "secondary"}
                      className="text-nowrap"
                      aria-label={`Capa de ${instrument}`}
                      onClick={() => setCoverInstrument(instrument)}
                      disabled={saving}
                    >
                      {hasCover ? "✓ Trocar capa" : "Capa"}
                    </Button>
                  )}
                </div>
                {instrument === "trompete" && hasOldPirata && (
                  <div className="score-card-details print-settings-back">
                    <ChoiceGroup legend="Verso das páginas">
                      <Radio className="is-block" name={`${heading}-trumpet-back`} label="Página de número"
                        checked={trumpetBack === "number"} disabled={saving}
                        onChange={() => setDraft((d) => ({ ...d, trumpetBack: "number" }))} />
                      <Radio className="is-block" name={`${heading}-trumpet-back`}
                        label={<>Pirata antigo <Badge pill>frente e verso</Badge></>}
                        aria-describedby={`${heading}-trumpet-back-hint`}
                        checked={trumpetBack === "legacy"} disabled={saving}
                        onChange={() => setDraft((d) => ({ ...d, trumpetBack: "legacy" }))} />
                      <p id={`${heading}-trumpet-back-hint`} className="text-muted small mb-0 ms-4">
                        Cada música sai com o pirata novo na frente e o antigo no verso.
                      </p>
                    </ChoiceGroup>
                  </div>
                )}
                {instrument === "trompete" && awaitingConversion && (
                  <div className="score-card-details print-settings-fallback text-muted small">
                    O verso com o pirata antigo fica disponível depois da conversão para o pirata novo.
                  </div>
                )}
                {fallback && extra > 0 && (
                  <div className="score-card-details print-settings-fallback">
                    <Checkbox
                      id={`fallback-${instrument}`}
                      label={`Usar ${fallback} nas músicas sem ${instrument} (+${extra})`}
                      checked={fallbackOn}
                      disabled={saving}
                      onChange={() => toggleFallback(instrument)}
                    />
                  </div>
                )}
              </div>
            );
          })}
        </div>
        {stats.length === 0 && (
          <p className="text-muted text-center">
            Nenhum instrumento disponível nas músicas deste caderninho.
          </p>
        )}
        {/* The buttons share the options' row where they fit. */}
        <div className="d-flex flex-wrap align-items-center gap-3 mt-3">
          <div>
            <div className="d-flex align-items-center">
              <Form.Check
                type="switch"
                id="back-number"
                label={stats.some(({ instrument }) => instrument === "trompete") && trumpetBack === "legacy"
                  ? "Página de número no verso dos outros instrumentos"
                  : "Página de número no verso"}
                checked={draft.backSheetPageNumber}
                disabled={saving}
                onChange={(e) => setDraft((d) => ({ ...d, backSheetPageNumber: e.target.checked }))}
              />
              <HelpIcon tooltip={BackPageTooltip} />
            </div>
            <div className="d-flex align-items-center">
              <Form.Check
                type="switch"
                id="anti-assedio"
                label="Cartilha anti-assédio"
                checked={draft.antiAssedioPages}
                disabled={saving}
                onChange={(e) => setDraft((d) => ({ ...d, antiAssedioPages: e.target.checked }))}
              />
              <HelpIcon tooltip={AntiAssedioTooltip} />
            </div>
          </div>
          <div className="d-flex flex-wrap align-items-center justify-content-end gap-2 ms-auto">
            <Button
              variant="text"
              disabled={saving || stats.length === 0}
              onClick={() => setTesting(true)}
            >
              Imprimir teste
            </Button>
            <Button
              variant="secondary"
              disabled={!dirty || saving}
              onClick={() => {
                setChanges(null);
                setCoverChanges(new Map());
                setError("");
              }}
            >
              Cancelar
            </Button>
            <Button disabled={!dirty || saving || !currentUser} onClick={() => void save()}>
              {saving ? <><Spinner animation="border" size="sm" aria-hidden /> Salvando…</> : "Salvar"}
            </Button>
          </div>
        </div>
        {error && <div className="text-danger mt-3" role="alert">{error}</div>}
      </section>
      {testing && (
        <SongbookPrintDialog
          songbook={songbook}
          source={testSource}
          settings={draft}
          onHide={() => setTesting(false)}
        />
      )}
      {coverInstrument && coverOptions && currentUser && (
        <SongbookCoverModal
          key={coverInstrument}
          instrument={coverInstrument}
          options={coverOptions}
          change={coverChanges.get(coverInstrument)}
          createPreview={services.createCoverPreview}
          onHide={() => setCoverInstrument(null)}
          onConfirm={(change) => {
            const next = new Map(coverChanges);
            if (change === undefined) {next.delete(coverInstrument);}
            else {next.set(coverInstrument, change);}
            setCoverChanges(next);
            setCoverInstrument(null);
          }}
        />
      )}
    </>
  );
}
