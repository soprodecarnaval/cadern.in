import { useId, useMemo, useRef, useState, type ReactNode } from "react";
import { Tab, Tabs } from "react-bootstrap";
import { TbChevronLeft, TbChevronRight, TbLock } from "react-icons/tb";
import { ADMIN_SECTIONS, type AdminData, type AdminSection } from "../../../../functions/src/siteAdminData";
import { Badge } from "../../atoms/Badge";
import { Button } from "../../atoms/Button";
import { Input } from "../../atoms/Input";
import { Modal } from "../../atoms/Modal";
import { Page } from "../../atoms/Page";
import { Select } from "../../atoms/Select";
import { NotFoundPage } from "../not-found/NotFoundPage";
import "./SiteAdminPage.css";
import { useDocumentTitle } from "../../components/navigation/useDocumentTitle";

const SECTIONS = {
  scores: {
    title: "Partituras", first: "Partitura",
    description: "Partituras de todos os projetos, publicadas ou não.",
    placeholder: "Título, compositor ou projeto",
    columns: ["Projeto", "Publicação", "Versões", "Origem", "Criada em"],
  },
  projects: {
    title: "Projetos", first: "Projeto",
    description: "Projetos ativos, seus donos e o tamanho de cada equipe.",
    placeholder: "Nome, identificador ou dono",
    columns: ["Dono", "Membros", "Criado em"],
  },
  songbooks: {
    title: "Caderninhos", first: "Caderninho",
    description: "Caderninhos publicados e não publicados, com o projeto de origem.",
    placeholder: "Título ou projeto",
    columns: ["Projeto", "Publicação", "Atualizado em"],
  },
  users: {
    title: "Usuários", first: "Usuário",
    description: "Contas cadastradas, sem exibir endereços de e-mail.",
    placeholder: "Nome ou UID",
    columns: ["UID", "Cadastro"],
  },
} as const;

export type SiteAdminState =
  | { status: "checking" | "denied" | "loading" | "error" }
  | { status: "ready"; data: AdminData };

export function SiteAdminPageView({ section, state, onSectionChange, onRetry, onUnpublishSongbook }: {
  section: AdminSection;
  state: SiteAdminState;
  onSectionChange: (section: AdminSection) => void;
  onRetry?: () => void;
  onUnpublishSongbook?: (songbookId: string) => Promise<void>;
}) {
  // Denied shows NotFoundPage, which names itself.
  useDocumentTitle(...(state.status === "denied" ? [] : [SECTIONS[section].title, "Administração"]));
  const tabId = useId();
  if (state.status === "checking") {
    return <Page><p role="status">Carregando…</p></Page>;
  }
  if (state.status === "denied") {
    return <NotFoundPage />;
  }

  const info = SECTIONS[section];
  return (
    <Page className="site-admin" data-analytics-ignore>
      <header className="site-admin-intro">
        <div className="site-admin-eyebrow">
          <span>Área interna</span>
          <Badge><TbLock aria-hidden="true" /> Conta cadern.in</Badge>
        </div>
        <h1>Administração</h1>
        <p>Consulte os registros do cadern.in, de todos os projetos, em um só lugar.</p>
      </header>
      <Tabs id={tabId} className="ds-tabs site-admin-tabs"
        aria-label="Seções da administração" activeKey={section} transition={false}
        onSelect={(key) => {
          const next = ADMIN_SECTIONS.find((name) => name === key);
          if (next && next !== section) { onSectionChange(next); }
        }}>
        {ADMIN_SECTIONS.map((key) => (
          <Tab key={key} eventKey={key} title={SECTIONS[key].title}>
            {key === section && (
              <div className="site-admin-panel">
                <div className="site-admin-panel-heading">
                  <h2>{info.title}</h2>
                  <p>{info.description}</p>
                </div>
                {state.status === "loading" && (
                  <div className="site-admin-message" role="status">Carregando registros…</div>
                )}
                {state.status === "error" && (
                  <div className="site-admin-message">
                    <p role="alert">Não foi possível carregar os registros.</p>
                    <Button variant="secondary" onClick={onRetry}>Tentar novamente</Button>
                  </div>
                )}
                {state.status === "ready" && <AdminTable data={state.data} onUnpublishSongbook={onUnpublishSongbook} />}
              </div>
            )}
          </Tab>
        ))}
      </Tabs>
      <p className="site-admin-note"><TbLock aria-hidden="true" /> {section === "songbooks" ?
        "A despublicação não exclui caderninhos nem altera suas versões." :
        "Somente leitura. Nenhum registro pode ser alterado por aqui."}</p>
    </Page>
  );
}

const dateFormat = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo" });
const nameOrder = new Intl.Collator("pt-BR");
const normalize = (value: string) => value.toLocaleLowerCase("pt-BR").normalize("NFD").replace(/\p{M}/gu, "");
const PAGE_SIZE = 10;
const NOT_PROVIDED = "Não informado";

function displayDate(date: number | null) {
  return date === null ? NOT_PROVIDED : <time dateTime={new Date(date).toISOString()}>{dateFormat.format(date)}</time>;
}

type TableRow = {
  id: string;
  name: string;
  date: number | null;
  subtitle?: string | null;
  search: string[];
  cells: ReactNode[];
  published?: boolean;
  source?: string;
};

function publication(published: boolean, feminine = false) {
  const labels = feminine ? ["Publicada", "Não publicada"] : ["Publicado", "Não publicado"];
  return <Badge variant={published ? "accent" : "muted"}>{labels[published ? 0 : 1]}</Badge>;
}

function describeRows(data: AdminData): TableRow[] {
  switch (data.section) {
    case "scores":
      return data.rows.map(({ id, name, composer, project, published, date, versions, forkedFrom }) => ({
        id, name: name || "Partitura sem título", subtitle: composer, date, published,
        search: [project.name ?? "", project.id, composer ?? ""],
        cells: [
          project.name || project.id, publication(published, true), versions ?? NOT_PROVIDED,
          forkedFrom ? <Badge>Derivada</Badge> : "Original", displayDate(date),
        ],
        source: forkedFrom ? [
          forkedFrom.name ? `${forkedFrom.name} (${forkedFrom.scoreId})` : forkedFrom.scoreId,
          forkedFrom.version !== null ? `versão ${forkedFrom.version}` : `ID da versão: ${forkedFrom.revisionId}`,
        ].join(" · ") : undefined,
      }));
    case "projects":
      return data.rows.map(({ id, name, slug, ownerName, members, date }) => ({
        id, name: name || "Projeto sem nome", subtitle: slug, date, search: [slug, ownerName ?? ""],
        cells: [ownerName ?? NOT_PROVIDED, members ?? NOT_PROVIDED, displayDate(date)],
      }));
    case "songbooks":
      return data.rows.map(({ id, name, project, published, date }) => ({
        id, name: name || "Caderninho sem título", date, published,
        search: [project.name ?? "", project.id],
        cells: [project.name || project.id, publication(published), displayDate(date)],
      }));
    case "users":
      return data.rows.map(({ id, name, date, siteAccount }) => ({
        id, name: name || "Usuário sem nome", subtitle: siteAccount ? "Conta cadern.in" : null,
        date, search: [], cells: [id, displayDate(date)],
      }));
  }
}

type UnpublishConfirmation = Pick<TableRow, "id" | "name"> & {
  status: "confirming" | "saving" | "error";
};

function AdminTable({ data, onUnpublishSongbook }: {
  data: AdminData;
  onUnpublishSongbook?: (songbookId: string) => Promise<void>;
}) {
  const info = SECTIONS[data.section];
  const hasPublicationFilter = data.section === "scores" || data.section === "songbooks";
  const rows = useMemo(() => describeRows(data), [data]);
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("all");
  const [sort, setSort] = useState("recent");
  const [page, setPage] = useState(1);
  const [details, setDetails] = useState<TableRow | null>(null);
  const [confirmation, setConfirmation] = useState<UnpublishConfirmation | null>(null);
  const [notice, setNotice] = useState("");
  const search = useRef<HTMLInputElement>(null);
  const summary = useRef<HTMLParagraphElement>(null);
  const focusSearchOnClose = useRef(false);
  const saving = confirmation?.status === "saving";
  const term = normalize(query.trim());
  const matches = rows.filter((row) =>
    (status === "all" || row.published === (status === "published")) &&
    normalize([row.name, row.id, ...row.search].join(" ")).includes(term),
  ).sort((a, b) => {
    if (sort !== "name" && a.date !== b.date) {
      if (a.date === null) { return 1; }
      if (b.date === null) { return -1; }
      return sort === "old" ? a.date - b.date : b.date - a.date;
    }
    return nameOrder.compare(a.name, b.name) || nameOrder.compare(a.id, b.id);
  });
  const totalPages = Math.max(1, Math.ceil(matches.length / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const offset = (currentPage - 1) * PAGE_SIZE;

  async function unpublish() {
    if (!confirmation || saving || !onUnpublishSongbook) { return; }
    setConfirmation({ ...confirmation, status: "saving" });
    try {
      await onUnpublishSongbook(confirmation.id);
      setNotice(`“${confirmation.name}” foi despublicado.`);
      // The action goes away after a success, so focus can't return there.
      focusSearchOnClose.current = true;
      setConfirmation(null);
    } catch {
      setConfirmation({ ...confirmation, status: "error" });
    }
  }

  if (!rows.length) {
    return <div className="site-admin-message" role="status">Ainda não há registros nesta seção.</div>;
  }
  return (
    <>
      <div className="site-admin-filters">
        <label className="site-admin-search">Buscar
          <Input ref={search} type="search" value={query} placeholder={info.placeholder}
            onChange={(event) => { setQuery(event.target.value); setPage(1); }} />
        </label>
        {hasPublicationFilter && (
          <label>Publicação
            <Select value={status} onChange={(event) => { setStatus(event.target.value); setPage(1); }}>
              <option value="all">Todos os estados</option>
              <option value="published">No ar</option>
              <option value="unpublished">Sem publicação</option>
            </Select>
          </label>
        )}
        <label>Ordenar por
          <Select value={sort} onChange={(event) => { setSort(event.target.value); setPage(1); }}>
            <option value="recent">Mais recentes</option>
            <option value="old">Mais antigos</option>
            <option value="name">Nome (A–Z)</option>
          </Select>
        </label>
      </div>
      {data.section === "songbooks" && (
        <div role="status">{notice && <p className="alert alert-success mx-3">{notice}</p>}</div>
      )}
      {!matches.length ? (
        <div className="site-admin-message">
          <p role="status">Nenhum resultado. Tente outro termo{hasPublicationFilter ? " ou ajuste o filtro de publicação" : ""}.</p>
          <Button variant="secondary" onClick={() => {
            setQuery(""); setStatus("all"); setPage(1); search.current?.focus();
          }}>Limpar busca e filtros</Button>
        </div>
      ) : (
        <>
          <p className="site-admin-scroll-hint">Deslize a tabela para ver as outras colunas.</p>
          <div className="site-admin-scroll" role="region" aria-label={`Tabela: ${info.title}`} tabIndex={0}>
            <table data-section={data.section}>
              <thead>
                <tr>
                  <th scope="col">{info.first}</th>
                  {info.columns.map((label) => <th key={label} scope="col">{label}</th>)}
                  <th scope="col">Ações</th>
                </tr>
              </thead>
              <tbody>
                {matches.slice(offset, offset + PAGE_SIZE).map((row) => (
                  <tr key={row.id}>
                    <th scope="row">
                      {row.name}
                      {row.subtitle && <small>{row.subtitle}</small>}
                    </th>
                    {row.cells.map((cell, index) => <td key={info.columns[index]}>{cell}</td>)}
                    <td>
                      <div className="d-flex flex-wrap justify-content-end gap-1">
                        <Button variant="text" size="sm" aria-label={`Detalhes: ${row.name}`}
                          onClick={() => setDetails(row)}>Detalhes</Button>
                        {data.section === "songbooks" && row.published && onUnpublishSongbook && (
                          <Button variant="text" size="sm" aria-label={`Despublicar: ${row.name}`}
                            onClick={() => {
                              setNotice("");
                              setConfirmation({ id: row.id, name: row.name, status: "confirming" });
                            }}>Despublicar</Button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="site-admin-pagination">
            <p ref={summary} tabIndex={-1} role="status">
              {offset + 1}–{Math.min(offset + PAGE_SIZE, matches.length)} de {matches.length} {matches.length === 1 ? "registro" : "registros"}
            </p>
            {totalPages > 1 && (
              <nav aria-label="Paginação">
                <Button variant="secondary" size="sm" aria-label="Página anterior" disabled={currentPage === 1}
                  onClick={() => { setPage(currentPage - 1); summary.current?.focus(); }}>
                  <TbChevronLeft aria-hidden="true" />
                </Button>
                <span>{currentPage} / {totalPages}</span>
                <Button variant="secondary" size="sm" aria-label="Próxima página" disabled={currentPage === totalPages}
                  onClick={() => { setPage(currentPage + 1); summary.current?.focus(); }}>
                  <TbChevronRight aria-hidden="true" />
                </Button>
              </nav>
            )}
          </div>
        </>
      )}
      <Modal show={details !== null} onHide={() => setDetails(null)} aria-labelledby="site-admin-detail-title"
        data-analytics-ignore centered>
        {details && (
          <>
            <Modal.Header closeButton closeLabel="Fechar">
              <Modal.Title id="site-admin-detail-title">{details.name}</Modal.Title>
            </Modal.Header>
            <Modal.Body>
              <dl className="site-admin-detail">
                {data.section !== "users" && <div><dt>ID do registro</dt><dd>{details.id}</dd></div>}
                {details.subtitle && data.section !== "users" && (
                  <div><dt>{data.section === "scores" ? "Compositor" : "Identificador"}</dt><dd>{details.subtitle}</dd></div>
                )}
                {details.cells.map((cell, index) => (
                  <div key={info.columns[index]}><dt>{info.columns[index]}</dt><dd>{cell}</dd></div>
                ))}
                {details.source && <div><dt>Partitura de origem</dt><dd>{details.source}</dd></div>}
              </dl>
            </Modal.Body>
          </>
        )}
      </Modal>
      <Modal show={confirmation !== null} onHide={() => { if (!saving) { setConfirmation(null); } }}
        onExited={() => {
          if (focusSearchOnClose.current) {
            focusSearchOnClose.current = false;
            search.current?.focus();
          }
        }}
        aria-labelledby="site-admin-unpublish-title" data-analytics-ignore centered>
        {confirmation && (
          <>
            <Modal.Header>
              <Modal.Title id="site-admin-unpublish-title">Despublicar caderninho?</Modal.Title>
            </Modal.Header>
            <Modal.Body>
              <p>“{confirmation.name}” deixará de aparecer no site público. O conteúdo será mantido e os admins do projeto poderão publicá-lo novamente.</p>
              {confirmation.status === "error" && (
                <p className="alert alert-danger mb-0" role="alert">Não foi possível despublicar. Tente novamente.</p>
              )}
            </Modal.Body>
            <Modal.Footer>
              <Button variant="secondary" disabled={saving} autoFocus onClick={() => setConfirmation(null)}>Cancelar</Button>
              <Button variant="danger" disabled={saving} aria-busy={saving} onClick={() => void unpublish()}>
                {saving ? "Despublicando…" : "Despublicar"}
              </Button>
            </Modal.Footer>
          </>
        )}
      </Modal>
    </>
  );
}
