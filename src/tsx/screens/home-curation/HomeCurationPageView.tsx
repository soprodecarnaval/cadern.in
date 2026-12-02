import { useLayoutEffect, useRef, useState } from "react";
import { MAX_FEATURED_SONGBOOKS } from "../../../lib/featuredSongbookSelection";
import { ROUTE_PATTERNS } from "../../../lib/routes";
import { Button } from "../../atoms/Button";
import { Input } from "../../atoms/Input";
import { Link } from "../../atoms/Link";
import { Page } from "../../atoms/Page";
import "./HomeCurationPage.css";

type Choice = { id: string; title: string; projectTitle: string };
type Draft = { choices: Choice[]; initialIds: string[]; configured: boolean };
export type CurationState =
  | { status: "loading" }
  | { status: "error" }
  | ({ status: "ready" } & Draft);

export function HomeCurationPageView({ state, onSave, onRetry }: {
  state: CurationState;
  onSave: (ids: string[]) => Promise<void>;
  onRetry: () => void;
}) {
  return (
    <Page className="home-curation" style={{ maxWidth: "52rem" }}>
      <h1>Caderninhos em destaque</h1>
      <p>Escolha quais caderninhos aparecem na página inicial e em que ordem.</p>
      {state.status === "loading" && <p role="status">Carregando caderninhos…</p>}
      {state.status === "error" && (
        <div>
          <p role="alert">Não foi possível carregar os destaques.</p>
          <Button onClick={onRetry}>Tentar novamente</Button>
        </div>
      )}
      {state.status === "ready"
        ? <CurationForm {...state} onSave={onSave} />
        : <Link to={ROUTE_PATTERNS.home}>Voltar à página inicial</Link>}
    </Page>
  );
}

const searchKey = (value: string) => value.toLocaleLowerCase("pt-BR")
  .normalize("NFD").replace(/\p{M}/gu, "");

function CurationForm({ choices, initialIds, configured, onSave }: Draft & {
  onSave: (ids: string[]) => Promise<void>;
}) {
  const [ids, setIds] = useState(initialIds);
  const [savedIds, setSavedIds] = useState<string[] | null>(configured ? initialIds : null);
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const selectedList = useRef<HTMLOListElement>(null);
  const selectedHeading = useRef<HTMLHeadingElement>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  const focusIndex = useRef<number | null>(null);
  const byId = new Map(choices.map((choice) => [choice.id, choice]));
  const changed = savedIds === null || savedIds.length !== ids.length ||
    savedIds.some((id, index) => id !== ids[index]);
  const unavailable = ids.some((id) => !byId.has(id));
  const saving = status === "saving";
  const term = searchKey(query.trim());
  const results = choices.filter(({ id, title, projectTitle }) =>
    !ids.includes(id) && searchKey(`${title} ${projectTitle}`).includes(term),
  );

  // Moving a keyed row can detach the focused DOM node. Restore focus
  // after the reordered rows have committed, including at the boundaries.
  useLayoutEffect(() => {
    if (focusIndex.current !== null) {
      (selectedList.current?.children.item(focusIndex.current) as HTMLElement | null)?.focus();
      focusIndex.current = null;
    }
  }, [ids]);

  function update(next: string[]) {
    setStatus("idle");
    setIds(next);
  }

  function move(index: number, by: -1 | 1) {
    const nextIndex = index + by;
    const next = [...ids];
    [next[index], next[nextIndex]] = [next[nextIndex], next[index]];
    focusIndex.current = nextIndex;
    update(next);
  }

  async function save() {
    setStatus("saving");
    try {
      await onSave(ids);
      setSavedIds(ids);
      setStatus("saved");
    } catch {
      setStatus("error");
    }
  }

  return (
    <div>
      <section aria-labelledby="featured-heading">
        <h2 id="featured-heading" tabIndex={-1} ref={selectedHeading}>
          Em destaque ({ids.length} de {MAX_FEATURED_SONGBOOKS})
        </h2>
        {ids.length === 0 && <p>Nenhum caderninho selecionado.</p>}
        {unavailable && <p role="status">Remova os caderninhos indisponíveis antes de salvar.</p>}
        <ol className="home-curation-list" ref={selectedList}>
          {ids.map((id, index) => {
            const book = byId.get(id);
            const label = book ? `${book.title} · ${book.projectTitle}` : "Caderninho indisponível";
            return (
              <li key={id} tabIndex={-1}>
                <div className="home-curation-row">
                  <span>{label}</span>
                  <div className="home-curation-actions">
                    <Button size="sm" variant="secondary" disabled={saving || index === 0}
                      aria-label={`Subir: ${label}`} onClick={() => move(index, -1)}>Subir</Button>
                    <Button size="sm" variant="secondary" disabled={saving || index === ids.length - 1}
                      aria-label={`Descer: ${label}`} onClick={() => move(index, 1)}>Descer</Button>
                    <Button size="sm" variant="danger-secondary" disabled={saving}
                      aria-label={`Remover: ${label}`} onClick={() => {
                        selectedHeading.current?.focus();
                        update(ids.filter((selected) => selected !== id));
                      }}>Remover</Button>
                  </div>
                </div>
              </li>
            );
          })}
        </ol>
      </section>

      <section aria-labelledby="available-heading">
        <h2 id="available-heading">Adicionar caderninhos publicados</h2>
        <label htmlFor="curation-search">Buscar por caderninho ou projeto</label>
        <Input id="curation-search" type="search" value={query} ref={searchInput}
          onChange={(event) => setQuery(event.target.value)} />
        {results.length === 0 && (
          <p>{term ? "Nenhum caderninho encontrado." : "Nenhum outro caderninho disponível."}</p>
        )}
        <ul className="home-curation-list home-curation-results" role="list">
          {results.map(({ id, title, projectTitle }) => (
            <li key={id} className="home-curation-row">
              <span>{title} · {projectTitle}</span>
              <Button size="sm" variant="secondary"
                disabled={saving || ids.length >= MAX_FEATURED_SONGBOOKS}
                aria-label={`Adicionar: ${title} · ${projectTitle}`} onClick={() => {
                  searchInput.current?.focus();
                  update([...ids, id]);
                }}>Adicionar</Button>
            </li>
          ))}
        </ul>
      </section>

      {status === "error" && <p role="alert">Não foi possível salvar os destaques. Tente novamente.</p>}
      <p role="status">
        {saving ? "Salvando destaques…" : status === "saved" ? "Destaques salvos." : changed ? "Seleção não salva." : ""}
      </p>
      <div className="home-curation-actions">
        <Link to={ROUTE_PATTERNS.home}>Voltar à página inicial</Link>
        <Button disabled={!changed || unavailable || saving} onClick={() => void save()}>
          Salvar destaques
        </Button>
      </div>
    </div>
  );
}
