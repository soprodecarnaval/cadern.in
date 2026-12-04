import { Modal } from "../../../atoms/Modal";
import { Input } from "../../../atoms/Input";
import { Button } from "../../../atoms/Button";
import { useEffect, useId, useMemo, useState } from "react";
import { Alert, Form, Spinner } from "react-bootstrap";
import type { Instrument } from "../../../../../types/instrument";
import type { CoverPreviewOptions } from "../../../../lib/pdfPreview";
import { PRINT_MAX_PX } from "../../../../lib/coverImages";

/** A new cover, or null to remove the saved one. */
export type CoverChange = File | null;

/**
 * Chooses an instrument's cover. Nothing is saved here: `onConfirm` hands over
 * the choice, which Configurações de PDF e impressão saves with its other changes.
 */
export function SongbookCoverModal({
  instrument, options, change, createPreview, onConfirm, onHide,
}: {
  instrument: Instrument;
  /** With the saved cover's image, if any. */
  options: CoverPreviewOptions;
  /** What was already chosen and not yet saved. */
  change?: CoverChange;
  createPreview: (options: CoverPreviewOptions) => Promise<string>;
  /** Undefined: back to what's saved. */
  onConfirm: (change: CoverChange | undefined) => void;
  onHide: () => void;
}) {
  const heading = useId();
  const [file, setFile] = useState<File | null>(change ?? null);
  const [removed, setRemoved] = useState(change === null);
  const [fileUrl, setFileUrl] = useState("");
  const [previewUrl, setPreviewUrl] = useState("");
  const [previewError, setPreviewError] = useState("");
  const [validationError, setValidationError] = useState("");
  const [previewAttempt, retryPreview] = useState(0);
  const hasSaved = !!options.coverImageUrl;
  const chosen = file ?? (removed && hasSaved ? null : undefined);
  const dirty = chosen !== change;

  useEffect(() => {
    if (!file) {
      setFileUrl("");
      return;
    }
    const url = URL.createObjectURL(file);
    setFileUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  const previewOptions = useMemo(() => ({
    ...options,
    coverImageUrl: file ? fileUrl : removed ? "" : options.coverImageUrl,
  }), [options, file, fileUrl, removed]);

  useEffect(() => {
    let active = true;
    let url = "";
    setPreviewUrl("");
    setPreviewError("");
    if (!file || fileUrl) {
      void createPreview(previewOptions).then((result) => {
        url = result;
        if (active) {
          setPreviewUrl(result);
        } else {
          URL.revokeObjectURL(result);
        }
      }).catch(() => {
        if (active) {
          setPreviewError("Não foi possível carregar a prévia. Verifique a imagem ou tente novamente.");
        }
      });
    }
    return () => {
      active = false;
      if (url) { URL.revokeObjectURL(url); }
    };
  }, [createPreview, previewOptions, previewAttempt, file, fileUrl]);

  return (
    <Modal show onHide={onHide} size="lg" centered aria-labelledby={heading}>
      <Modal.Header closeButton>
        <Modal.Title id={heading}>Capa · {instrument.charAt(0).toUpperCase() + instrument.slice(1)}</Modal.Title>
      </Modal.Header>
      <Modal.Body>
        <p className="text-muted small mb-2">{options.title} · Prévia da capa</p>
        <div className="bg-light rounded p-2 mb-2" style={{ aspectRatio: "18 / 13" }}>
          {previewUrl ? (
            <img title="Prévia da capa no PDF" alt="Prévia da capa do caderninho" src={previewUrl} className="w-100 h-100 bg-white" style={{ objectFit: "contain" }} />
          ) : previewError ? null : (
            <div className="d-flex h-100 align-items-center justify-content-center" role="status">
              <Spinner animation="border" aria-label="Carregando prévia" />
            </div>
          )}
        </div>
        <p className="text-muted small text-center">18 × 13 cm · paisagem</p>
        <p className="text-muted small">
          {removed ? "A capa será removida ao salvar." : file ? "Alteração ainda não salva." : hasSaved ? "Capa salva para este instrumento." : "Nenhuma imagem salva. A prévia mostra a página padrão."}
        </p>
        <Form.Group controlId="songbook-cover-image">
          <Form.Label>Selecionar imagem</Form.Label>
          <Form.Control as={Input} type="file" accept="image/png,image/jpeg"
            onChange={(event: React.ChangeEvent<HTMLInputElement>) => {
              const selected = event.target.files?.[0];
              event.target.value = "";
              if (!selected) { return; }
              if (!["image/png", "image/jpeg"].includes(selected.type)) {
                setValidationError("Selecione uma imagem PNG ou JPEG. A capa anterior foi mantida.");
                return;
              }
              setValidationError("");
              setRemoved(false);
              setFile(selected);
            }} />
          <Form.Text>
            PNG ou JPEG. Tamanho recomendado: {PRINT_MAX_PX.long} × {PRINT_MAX_PX.short} px
            (A4 a 300 dpi)
          </Form.Text>
        </Form.Group>
        {file && <p className="small text-break mt-2 mb-0">{file.name}</p>}
        {(file || (hasSaved && !removed)) && (
          <Button variant="danger-secondary" size="sm" className="mt-3" onClick={() => {
            setFile(null);
            setRemoved(true);
            setValidationError("");
          }}>Remover capa</Button>
        )}
        {validationError && <Alert variant="danger" className="mt-3 mb-0">{validationError}</Alert>}
        {previewError && <Alert variant="danger" className="mt-3 mb-0">
          {previewError}{" "}
          <Button variant="danger-secondary" size="sm" onClick={() => retryPreview((n) => n + 1)}>Tentar novamente</Button>
        </Alert>}
      </Modal.Body>
      <Modal.Footer>
        <Button variant="secondary" onClick={onHide}>Cancelar</Button>
        <Button onClick={() => onConfirm(chosen)} disabled={!dirty || !previewUrl || !!previewError || !!validationError}>
          Confirmar
        </Button>
      </Modal.Footer>
    </Modal>
  );
}
