import { Button } from "../../../atoms/Button";
import { ProjectBreadcrumb } from "../../../components/navigation/ProjectBreadcrumb";
import { Page } from "../../../atoms/Page";
import { Input } from "../../../atoms/Input";
import { Modal } from "../../../atoms/Modal";
import { useEffect, useState } from "react";
import { Alert, Form, Spinner, Table } from "react-bootstrap";
import { Badge } from "../../../atoms/Badge";
import { useNavigate, useParams } from "react-router-dom";
import { projectPath, projectsPath } from "../../../../lib/routes";

import type { ProjectPendingInvitation, WithId } from "../../../../lib/db";
import {
  canDeleteProject,
  canGrantRole,
  canInvite,
  canRemoveMember,
  grantableRoles,
  isAdmin,
  isOwner,
} from "../../../../lib/roles";

import type {
  InvitableRole,
  ProjectDoc,
  ProjectMemberDoc,
  UserProjectRole,
} from "../../../../../types/docs";
import { useDocumentTitle } from "../../../components/navigation/useDocumentTitle";

const ROLE_LABELS: Record<UserProjectRole, string> = {
  owner: "Dono",
  admin: "Admin",
  editor: "Editor",
  reviewer: "Revisor",
};

function formatDate(timestamp: unknown): string {
  if (!timestamp || typeof timestamp !== "object") {
    return "—";
  }
  const ts = timestamp as { toDate?: () => Date };
  if (!ts.toDate) {
    return "—";
  }
  return ts.toDate().toLocaleDateString("pt-BR");
}

export type ProjectSettingsPageServices = Pick<
  typeof import("../../../../lib/db"),
  | "getProjectBySlug"
  | "getProjectMembers"
  | "updateProjectTitle"
  | "removeProjectMember"
  | "updateProjectMemberRole"
  | "transferProjectOwnership"
  | "inviteProjectMember"
  | "getProjectPendingInvitations"
  | "cancelProjectInvitation"
  | "softDeleteProject"
>;

export function ProjectSettingsPageView({
  services,
  currentUser,
}: {
  services: ProjectSettingsPageServices;
  currentUser: import("firebase/auth").User | null;
}) {
  const { slug } = useParams<{ slug: string }>();

  const navigate = useNavigate();
  const [project, setProject] = useState<WithId<ProjectDoc> | null | "loading">(
    "loading",
  );
  const [members, setMembers] = useState<ProjectMemberDoc[]>([]);
  const myRole = members.find((member) => member.uid === currentUser?.uid)?.role;
  const canManage = isAdmin(myRole);
  const [invitations, setInvitations] = useState<ProjectPendingInvitation[]>([]);
  const [invitationsError, setInvitationsError] = useState("");
  const [invitationsVersion, setInvitationsVersion] = useState(0);
  const refreshInvitations = () => setInvitationsVersion((version) => version + 1);
  useDocumentTitle("Configurações", project !== "loading" && project && !project.deletedAt ? project.title : undefined);

  const [titleInput, setTitleInput] = useState("");
  const [titlePending, setTitlePending] = useState(false);
  const [titleSuccess, setTitleSuccess] = useState("");
  const [titleError, setTitleError] = useState("");

  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRole, setInviteRole] = useState<InvitableRole>("reviewer");
  const [invitePending, setInvitePending] = useState(false);
  const [inviteMessage, setInviteMessage] = useState<{
    ok: boolean;
    text: string;
  } | null>(null);

  const [memberPending, setMemberPending] = useState(false);
  const [memberMessage, setMemberMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [transferTarget, setTransferTarget] = useState<ProjectMemberDoc | null>(null);
  const [transferError, setTransferError] = useState("");
  const [cancellingInvite, setCancellingInvite] = useState<string | null>(null);

  useEffect(() => {
    if (!slug) {
      return;
    }
    let active = true;
    setProject("loading");
    void Promise.all([
      services.getProjectBySlug(slug),
      services.getProjectMembers(slug),
    ]).then(([p, projectMembers]) => {
      if (active) {
        setProject(p);
        setTitleInput(p?.title ?? "");
        setMembers(projectMembers);
      }
    }, () => { if (active) { setProject(null); } });
    return () => { active = false; };
  }, [slug, services]);

  useEffect(() => {
    if (!slug || !canManage || project === "loading" || project?.id !== slug || project.deletedAt) {
      return;
    }
    let active = true;
    setInvitationsError("");
    void services.getProjectPendingInvitations(slug).then(
      (pending) => { if (active) { setInvitations(pending); } },
      () => { if (active) { setInvitationsError("Não foi possível carregar os convites."); } },
    );
    return () => { active = false; };
  }, [slug, canManage, project, services, invitationsVersion]);

  if (project === "loading") {
    return (
      <Page className="mt-4">
        <Spinner animation="border" />
      </Page>
    );
  }

  if (!project || project.deletedAt || !currentUser) {
    return (
      <Page className="mt-4">
        <Alert variant="danger">Projeto não encontrado ou acesso negado.</Alert>
      </Page>
    );
  }

  if (!canManage) {
    return (
      <Page className="mt-4">
        <Alert variant="danger">Sem permissão para acessar esta página.</Alert>
      </Page>
    );
  }

  const handleSaveTitle = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!slug) {
      return;
    }
    setTitleError("");
    setTitleSuccess("");
    setTitlePending(true);
    try {
      await services.updateProjectTitle(slug, titleInput);
      setProject({ ...project, title: titleInput });
      setTitleSuccess("Nome atualizado!");
    } catch (err: unknown) {
      setTitleError(err instanceof Error ? err.message : "Erro ao salvar");
    } finally {
      setTitlePending(false);
    }
  };

  const handleInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!slug) {
      return;
    }
    setInvitePending(true);
    setInviteMessage(null);
    try {
      const result = await services.inviteProjectMember(slug, inviteEmail.trim(), inviteRole);
      switch (result.status) {
        case "already-member":
          setInviteMessage({ ok: false, text: `${result.displayName} já é membro do projeto.` });
          return;
        case "already-invited":
          setInviteMessage({ ok: false, text: "Já existe um convite pendente para este e-mail." });
          refreshInvitations();
          return;
        case "invited":
          setInviteMessage({ ok: true, text: `Convite enviado para ${result.displayName}!` });
          break;
        case "awaiting-signup":
          setInviteMessage({
            ok: result.emailSent,
            text: result.emailSent
              ? "Convite por e-mail enviado. O convite ficará disponível após a confirmação da conta."
              : "Convite salvo, mas não foi possível confirmar o envio do e-mail. Para tentar de novo, cancele e reenvie.",
          });
          break;
      }
      refreshInvitations();
      setInviteEmail("");
    } catch (error) {
      setInviteMessage({
        ok: false,
        text: error && typeof error === "object" && "code" in error &&
          error.code === "functions/resource-exhausted"
          ? "Limite diário de convites para novas contas atingido. Tente amanhã."
          : "Não foi possível enviar o convite. Tente novamente.",
      });
    } finally {
      setInvitePending(false);
    }
  };

  const handleRoleChange = async (uid: string, role: InvitableRole) => {
    if (!slug || memberPending) {
      return;
    }
    setMemberPending(true);
    setMemberMessage(null);
    try {
      await services.updateProjectMemberRole(slug, uid, role);
      setMembers((prev) => prev.map((m) => (m.uid === uid ? { ...m, role } : m)));
    } catch {
      setMemberMessage({ ok: false, text: "Não foi possível alterar o papel. Tente novamente." });
    } finally {
      setMemberPending(false);
    }
  };

  const handleTransfer = async () => {
    if (!slug || !transferTarget || !isOwner(myRole) || memberPending) {
      return;
    }
    setMemberPending(true);
    setMemberMessage(null);
    setTransferError("");
    try {
      await services.transferProjectOwnership(slug, transferTarget.uid);
      setMembers((prev) => prev.map((m) => {
        if (m.uid === transferTarget.uid) { return { ...m, role: "owner" }; }
        if (m.uid === currentUser.uid) { return { ...m, role: "admin" }; }
        return m;
      }));
      setInviteRole((role) => role === "admin" ? "reviewer" : role);
      setTransferTarget(null);
      setMemberMessage({ ok: true, text: `Projeto transferido para ${transferTarget.displayName}.` });
    } catch {
      setTransferError("Não foi possível transferir o projeto. Tente novamente.");
    } finally {
      setMemberPending(false);
    }
  };

  const handleRemoveMember = async (uid: string) => {
    if (!slug || memberPending || !confirm("Remover este membro do projeto?")) {
      return;
    }
    setMemberPending(true);
    setMemberMessage(null);
    try {
      await services.removeProjectMember(slug, uid);
      setMembers((prev) => prev.filter((m) => m.uid !== uid));
    } catch {
      setMemberMessage({ ok: false, text: "Não foi possível remover este membro. Tente novamente." });
    } finally {
      setMemberPending(false);
    }
  };

  const invitationKey = (inv: ProjectPendingInvitation) => `${inv.kind}:${inv.id}`;
  const handleCancelInvitation = async (inv: ProjectPendingInvitation) => {
    if (!slug || cancellingInvite || !confirm("Cancelar este convite?")) {
      return;
    }
    setCancellingInvite(invitationKey(inv));
    try {
      await services.cancelProjectInvitation(slug, inv);
      refreshInvitations();
    } catch {
      setInvitationsError("Não foi possível cancelar o convite. Recarregue a página e tente novamente.");
    } finally {
      setCancellingInvite(null);
    }
  };

  const showActions = isOwner(myRole) && members.some((m) => m.role !== "owner");

  return (
    <Page className="mt-4" style={{ maxWidth: 680 }}>
      <ProjectBreadcrumb member project={{ id: project.id, title: project.title }} current="Configurações" />
      <h2 className="mb-4">Configurações: {project.title}</h2>

      {/* Title */}
      <section className="mb-5">
        <h5>Nome do projeto</h5>
        <Form onSubmit={(e) => void handleSaveTitle(e)}>
          <Form.Group className="mb-2">
            <Form.Control as={Input}
              aria-label="Nome do projeto"
              type="text"
              value={titleInput}
              onChange={(e) => setTitleInput(e.target.value)}
              required
            />
            <Form.Text className="text-muted">
              Slug: <code className="text-black">{projectPath(project.slug)}</code> (imutável)
            </Form.Text>
          </Form.Group>
          <Button type="submit" size="sm" disabled={titlePending}>
            {titlePending ? <Spinner animation="border" size="sm" /> : "Salvar"}
          </Button>
          {titleSuccess && (
            <span className="ms-2 text-success">{titleSuccess}</span>
          )}
          {titleError && <span className="ms-2 text-danger">{titleError}</span>}
        </Form>
      </section>

      {/* Members */}
      <section className="mb-5">
        <h5>Membros</h5>
        <Table bordered responsive size="sm" className="align-middle">
          <thead>
            <tr>
              <th>Nome</th>
              <th>Papel</th>
              {showActions && <th>Ações</th>}
            </tr>
          </thead>
          <tbody>
            {members.map((member) => {
              const { uid, role, displayName } = member;
              const isSelf = uid === currentUser.uid;
              const options = grantableRoles(myRole).filter(
                (r) => r === role || canGrantRole(myRole, role, r, isSelf),
              );
              const canManageMember = role !== "owner" && canRemoveMember(myRole, isSelf);
              return (
                <tr key={uid}>
                  <td>
                    {displayName}
                    {isSelf && <span className="text-muted"> (você)</span>}
                  </td>
                  <td>
                    {options.length > 1 ? (
                      <Form.Select className="ds-field ds-select"
                        aria-label={`Papel de ${displayName}`}
                        size="sm"
                        value={role}
                        disabled={memberPending}
                        onChange={(e) =>
                          void handleRoleChange(
                            uid,
                            e.target.value as InvitableRole,
                          )
                        }
                        style={{ width: "auto" }}
                      >
                        {options.map((r) => (
                          <option key={r} value={r}>
                            {ROLE_LABELS[r]}
                          </option>
                        ))}
                      </Form.Select>
                    ) : (
                      <Badge variant="strong">
                        {ROLE_LABELS[role]}
                      </Badge>
                    )}
                  </td>
                  {showActions && (
                    <td>
                      {canManageMember && (
                        <div className="d-flex flex-wrap gap-2">
                          <Button
                            size="sm"
                            variant="secondary"
                            aria-label={`Transferir projeto para ${displayName}`}
                            disabled={memberPending}
                            onClick={() => {
                              setTransferError("");
                              setTransferTarget(member);
                            }}
                          >
                            Transferir
                          </Button>
                          <Button
                            size="sm"
                            variant="danger-secondary"
                            aria-label={`Remover ${displayName}`}
                            disabled={memberPending}
                            onClick={() => void handleRemoveMember(uid)}
                          >
                            Remover
                          </Button>
                        </div>
                      )}
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </Table>
        {memberMessage && (
          <p role={memberMessage.ok ? "status" : "alert"}>
            {memberMessage.text}
          </p>
        )}
      </section>
      <Modal
        show={transferTarget !== null}
        onHide={() => { if (!memberPending) { setTransferTarget(null); } }}
        aria-labelledby="transfer-project-title"
      >
        <Modal.Header closeButton={!memberPending}>
          <Modal.Title id="transfer-project-title">Transferir projeto</Modal.Title>
        </Modal.Header>
        <Modal.Body>
          <p><strong>{transferTarget?.displayName}</strong> será dono do projeto. Você continuará como admin, mas perderá as permissões exclusivas de dono.</p>
          {transferError && <Alert variant="danger">{transferError}</Alert>}
        </Modal.Body>
        <Modal.Footer>
          <Button variant="secondary" disabled={memberPending} onClick={() => setTransferTarget(null)}>
            Cancelar
          </Button>
          <Button disabled={memberPending} onClick={() => void handleTransfer()}>
            {memberPending ? "Transferindo…" : "Confirmar transferência"}
          </Button>
        </Modal.Footer>
      </Modal>

      {/* Invite */}
      {canInvite(myRole) && (
        <section className="mb-5">
          <h5>Convidar</h5>
          <Form
            onSubmit={(e) => void handleInvite(e)}
            className="d-flex gap-2 align-items-end flex-wrap"
          >
            <Form.Group controlId="project-invite-email">
              <Form.Label>E-mail</Form.Label>
              <Form.Control as={Input}
                type="email"
                value={inviteEmail}
                onChange={(e) => setInviteEmail(e.target.value)}
                onBlur={() => setInviteEmail((email) => email.trim())}
                placeholder="E-mail"
                required
                style={{ width: 240 }}
              />
            </Form.Group>
            <Form.Group controlId="project-invite-role">
              <Form.Label>Papel</Form.Label>
              <Form.Select className="ds-field ds-select"
                value={inviteRole}
                onChange={(e) => setInviteRole(e.target.value as InvitableRole)}
                style={{ width: "auto" }}
              >
                {grantableRoles(myRole).map((r) => (
                  <option key={r} value={r}>
                    {ROLE_LABELS[r]}
                  </option>
                ))}
              </Form.Select>
            </Form.Group>
            {/* As tall as the fields beside it (48px). */}
            <Button type="submit" disabled={invitePending} style={{ minHeight: 48 }}>
              {invitePending ? (
                <Spinner animation="border" size="sm" />
              ) : (
                "Convidar"
              )}
            </Button>
            {inviteMessage && (
              <span
                role={inviteMessage.ok ? "status" : "alert"}
                className={`${inviteMessage.ok ? "text-success" : "text-danger"} align-self-end`}
              >
                {inviteMessage.text}
              </span>
            )}
          </Form>
        </section>
      )}

      {/* Pending invitations log */}
      {(invitations.length > 0 || invitationsError) && (
        <section className="mb-5">
          <h5>Convites pendentes</h5>
          {invitationsError && <Alert variant="danger">{invitationsError}</Alert>}
          {invitations.length > 0 && <Table bordered responsive size="sm" className="align-middle">
            <thead>
              <tr>
                <th>Para</th>
                <th>Papel</th>
                <th>Enviado em</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {invitations.map((inv) => (
                <tr key={invitationKey(inv)}>
                  <td className="text-break">
                    {inv.recipient}
                    {inv.kind === "signup" && <div className="text-muted">Aguardando confirmação da conta</div>}
                  </td>
                  <td>
                    <Badge variant="strong">
                      {ROLE_LABELS[inv.role]}
                    </Badge>
                  </td>
                  <td>{formatDate(inv.createdAt)}</td>
                  <td>
                    {grantableRoles(myRole).includes(inv.role) && (
                      <Button
                        size="sm"
                        variant="secondary"
                        disabled={cancellingInvite !== null}
                        aria-label={`Cancelar convite para ${inv.recipient}`}
                        onClick={() => void handleCancelInvitation(inv)}
                      >
                        {cancellingInvite === invitationKey(inv) ? "Cancelando…" : "Cancelar"}
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </Table>}
        </section>
      )}

      {canDeleteProject(myRole) && (
        <DeleteProjectSection
          services={services}
          project={project}
          onDeleted={() => void navigate(projectsPath())}
        />
      )}
    </Page>
  );
}

/**
 * Owner-only. Asks for the project's name before soft-deleting it, since its
 * scores disappear with it and there is no restore in the app.
 */
function DeleteProjectSection({
  services,
  project,
  onDeleted,
}: {
  services: ProjectSettingsPageServices;
  project: WithId<ProjectDoc>;
  onDeleted: () => void;
}) {
  const [confirmation, setConfirmation] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  const handleDelete = async (e: React.FormEvent) => {
    e.preventDefault();
    setPending(true);
    setError("");
    try {
      await services.softDeleteProject(project.id);
      onDeleted();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Erro ao excluir");
      setPending(false);
    }
  };

  return (
    <section className="mb-5 border border-danger rounded p-3">
      <h5 className="text-danger">Zona de perigo</h5>
      <p className="mb-2">
        Excluir o projeto esconde todas as suas partituras e não pode ser
        desfeito pelo site. Para confirmar, digite o nome do projeto:{" "}
        <strong>{project.title}</strong>
      </p>
      <Form
        onSubmit={(e) => void handleDelete(e)}
        className="d-flex gap-2 align-items-start flex-wrap"
      >
        <Form.Control as={Input}
          aria-label="Confirme o nome do projeto"
          value={confirmation}
          onChange={(e) => setConfirmation(e.target.value)}
          placeholder={project.title}
          style={{ width: 240 }}
        />
        <Button
          type="submit"
          variant="danger"
          disabled={pending || confirmation !== project.title}
          style={{ minHeight: 48 }}
        >
          {pending ? (
            <Spinner animation="border" size="sm" />
          ) : (
            "Excluir projeto"
          )}
        </Button>
      </Form>
      {error && <div className="text-danger mt-2">{error}</div>}
    </section>
  );
}
