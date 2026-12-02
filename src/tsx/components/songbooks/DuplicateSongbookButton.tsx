import { useState, type FormEvent } from "react";
import { Form, Spinner } from "react-bootstrap";
import { useNavigate } from "react-router-dom";
import type { User } from "firebase/auth";
import { copyTitle, duplicateSongbook, type DuplicateSongbookServices } from "../../../lib/duplicateSongbook";
import { songbookEditPath } from "../../../lib/routes";
import { Button, type ButtonProps } from "../../atoms/Button";
import { Input } from "../../atoms/Input";
import { Modal } from "../../atoms/Modal";
import { DuplicateIcon } from "./DuplicateIcon";

export type DuplicateSongbookButtonServices = DuplicateSongbookServices;

/**
 * "Duplicar" (ticket 029): copies a songbook within its own project and opens
 * the copy's editor, where it can be reorganized. Callers show it only to the
 * project's admins (canDuplicateSongbook); signed-out people never see it.
 */
export function DuplicateSongbookButton({
  songbook,
  user,
  services,
  size = "sm",
  variant = "secondary",
  iconOnly = false,
  className,
}: {
  songbook: { id: string; title: string; projectId: string };
  user: User | null;
  services: DuplicateSongbookButtonServices;
  size?: ButtonProps["size"];
  variant?: ButtonProps["variant"];
  /** Just the icon (project page rows, 036); the label stays the accessible name. */
  iconOnly?: boolean;
  className?: string;
}) {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  if (!user) {
    return null;
  }

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (pending) {return;}
    setPending(true);
    setError("");
    try {
      const copy = await duplicateSongbook(
        { sourceId: songbook.id, targetProjectId: songbook.projectId, title, createdBy: user.uid },
        services,
      );
      setOpen(false);
      void navigate(songbookEditPath(copy.projectId, copy.slug));
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Não foi possível duplicar.");
    } finally {
      setPending(false);
    }
  };

  return (
    <>
      <Button
        size={size}
        variant={variant}
        className={className}
        onClick={() => {
          setTitle(copyTitle(songbook.title));
          setError("");
          setOpen(true);
        }}
        aria-label={`Duplicar ${songbook.title}`}
        title={iconOnly ? `Duplicar ${songbook.title}` : undefined}
      >
        {iconOnly ? <DuplicateIcon /> : "Duplicar"}
      </Button>
      <Modal show={open} onHide={() => { if (!pending) {setOpen(false);} }}>
        <Form onSubmit={(e) => void submit(e)}>
          <Modal.Header closeButton={!pending}>
            <Modal.Title>Duplicar caderninho</Modal.Title>
          </Modal.Header>
          <Modal.Body>
            <p>
              A cópia fica neste projeto, usa as mesmas versões das partituras e
              começa não publicada. Depois você pode reorganizá-la.
            </p>
            <Form.Group className="mb-3" controlId="duplicate-songbook-title">
              <Form.Label>Título da cópia</Form.Label>
              <Form.Control
                as={Input}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                disabled={pending}
                required
              />
            </Form.Group>
            {error && <div role="alert" className="text-danger">{error}</div>}
          </Modal.Body>
          <Modal.Footer>
            <Button variant="secondary" disabled={pending} onClick={() => setOpen(false)}>
              Cancelar
            </Button>
            <Button type="submit" disabled={pending || !title.trim()}>
              {pending ? <Spinner animation="border" size="sm" /> : "Duplicar e editar"}
            </Button>
          </Modal.Footer>
        </Form>
      </Modal>
    </>
  );
}
