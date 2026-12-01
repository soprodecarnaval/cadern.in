import { Select } from "../../../atoms/Select";
import { Modal } from "../../../atoms/Modal";
import { Input } from "../../../atoms/Input";
import { Button } from "../../../atoms/Button";
import type { User } from "firebase/auth";
import { useEffect, useState } from "react";
import { Form, Spinner } from "react-bootstrap";
import { Link, useNavigate } from "react-router-dom";
import type { WithId } from "../../../../lib/db";
import { isAdmin } from "../../../../lib/roles";

import { newProjectPath, songbookDetailsPath } from "../../../../lib/routes";

import type { ProjectDoc } from "../../../../../types/docs";
import type { SongbookItemViewModel } from "../../../../../types/viewModels";

/**
 * Saves the homepage builder's list as a songbook of a project the user
 * administers. A user with no project is prompted to create one, rather
 * than getting one created silently.
 */
export type SaveSongbookModalServices = Pick<
  typeof import("../../../../lib/db"),
  "getMemberRole" | "getUserMemberProjects"
> & {
  saveAsNewSongbook: typeof import("../../../../lib/saveSongbook").saveAsNewSongbook;
};

export function SaveSongbookModalView({
  services,

  show,
  user,
  items,
  onHide,
}: {
  services: SaveSongbookModalServices;

  show: boolean;
  user: User;
  items: SongbookItemViewModel[];
  onHide: () => void;
}) {
  const navigate = useNavigate();
  const [projects, setProjects] = useState<WithId<ProjectDoc>[] | null>(null);
  const [projectId, setProjectId] = useState("");
  const [title, setTitle] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!show) {
      return;
    }
    void (async () => {
      const memberOf = await services.getUserMemberProjects(user.uid);
      const roles = await Promise.all(
        memberOf.map((p) => services.getMemberRole(p.id, user.uid)),
      );
      const mine = memberOf.filter((_, i) => isAdmin(roles[i]));
      setProjects(mine);
      setProjectId(mine[0]?.id ?? "");
    })();
  }, [show, user, services]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setPending(true);
    setError("");
    try {
      const { slug } = await services.saveAsNewSongbook({
        projectId,
        title,
        items,
        user,
      });
      void navigate(songbookDetailsPath(projectId, slug));
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Erro ao salvar");
      setPending(false);
    }
  };

  return (
    <Modal show={show} onHide={onHide}>
      <Form onSubmit={(e) => void handleSave(e)}>
        <Modal.Header closeButton>
          <Modal.Title>Salvar caderninho</Modal.Title>
        </Modal.Header>
        <Modal.Body>
          {projects === null ? (
            <Spinner animation="border" size="sm" />
          ) : projects.length === 0 ? (
            <p className="mb-0">
              <Link to={newProjectPath()} onClick={onHide}>
                Criar um novo projeto
              </Link>
              .
            </p>
          ) : (
            <>
              <Form.Group className="mb-3" controlId="save-songbook-title">
                <Form.Label>Título</Form.Label>
                <Form.Control as={Input}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  required
                />
              </Form.Group>
              <Form.Group className="mb-3" controlId="save-songbook-project">
                <Form.Label>Projeto</Form.Label>
                <Select
                  value={projectId}
                  onChange={(e) => setProjectId(e.target.value)}
                >
                  {projects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.title}
                    </option>
                  ))}
                </Select>
              </Form.Group>
            </>
          )}
          {error && <div className="text-danger">{error}</div>}
        </Modal.Body>
        <Modal.Footer>
          <Button variant="secondary" onClick={onHide}>
            Cancelar
          </Button>
          <Button
            type="submit"
            disabled={pending || !projectId || items.length === 0}
          >
            {pending ? <Spinner animation="border" size="sm" /> : "Salvar"}
          </Button>
        </Modal.Footer>
      </Form>
    </Modal>
  );
}
