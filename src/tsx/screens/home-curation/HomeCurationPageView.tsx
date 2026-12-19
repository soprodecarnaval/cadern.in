import { Accessibility } from "@dnd-kit/dom";
import { isSortable } from "@dnd-kit/dom/sortable";
import { DragDropProvider, type DragEndEvent } from "@dnd-kit/react";
import { useSortable } from "@dnd-kit/react/sortable";
import { useRef, useState } from "react";
import { TbPlus, TbTrash } from "react-icons/tb";
import { MAX_FEATURED_SONGBOOKS } from "../../../lib/featuredSongbookSelection";
import { ROUTE_PATTERNS } from "../../../lib/routes";
import { Button } from "../../atoms/Button";
import { Input } from "../../atoms/Input";
import { Link } from "../../atoms/Link";
import { Page } from "../../atoms/Page";
import "./HomeCurationPage.css";
import { useDocumentTitle } from "../../components/navigation/useDocumentTitle";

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
  useDocumentTitle("Caderninhos em destaque");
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
  const selectedHeading = useRef<HTMLHeadingElement>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  const byId = new Map(choices.map((choice) => [choice.id, choice]));
  const changed = savedIds === null || savedIds.length !== ids.length ||
    savedIds.some((id, index) => id !== ids[index]);
  const unavailable = ids.some((id) => !byId.has(id));
  const saving = status === "saving";
  const term = searchKey(query.trim());
  const results = choices.filter(({ id, title, projectTitle }) =>
    !ids.includes(id) && searchKey(`${title} ${projectTitle}`).includes(term),
  );

  function update(next: string[]) {
    setStatus("idle");
    setIds(next);
  }

  function reorder({ canceled, operation: { source } }: DragEndEvent) {
    if (canceled || !isSortable(source) || source.index === source.initialIndex) { return; }
    // The sortable plugin tracks the destination index and previews it in the
    // DOM. Commit the same order to the draft only after a completed drag.
    const next = [...ids];
    const [moved] = next.splice(source.initialIndex, 1);
    next.splice(source.index, 0, moved);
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
        {ids.length > 1 && <p>Arraste pela alça para mudar a ordem.</p>}
        {unavailable && <p role="status">Remova os caderninhos indisponíveis antes de salvar.</p>}
        <DragDropProvider
          plugins={(defaults) => [
            ...defaults.filter((plugin) => plugin !== Accessibility),
            Accessibility.configure({
              screenReaderInstructions: {
                draggable: "Pressione Espaço para mover, use as setas acima e abaixo, pressione Espaço para soltar ou Escape para cancelar.",
              },
              announcements: {
                dragstart: () => "Movendo caderninho.",
                dragend: ({ canceled, operation: { source } }: DragEndEvent) =>
                  canceled || !isSortable(source)
                    ? "Movimento cancelado."
                    : `Caderninho na posição ${source.index + 1}.`,
              },
            }),
          ]}
          onDragEnd={reorder}
        >
          <ol className="home-curation-list">
            {ids.map((id, index) => {
              const book = byId.get(id);
              const label = book ? `${book.title} · ${book.projectTitle}` : "Caderninho indisponível";
              return (
                <FeaturedRow
                  key={id}
                  id={id}
                  index={index}
                  label={label}
                  saving={saving}
                  canDrag={ids.length > 1 && !saving}
                  onRemove={() => {
                    selectedHeading.current?.focus();
                    update(ids.filter((selected) => selected !== id));
                  }}
                />
              );
            })}
          </ol>
        </DragDropProvider>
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
              <Button className="home-curation-icon-button" variant="text" title="Adicionar"
                disabled={saving || ids.length >= MAX_FEATURED_SONGBOOKS}
                aria-label={`Adicionar: ${title} · ${projectTitle}`} onClick={() => {
                  searchInput.current?.focus();
                  update([...ids, id]);
                }}>
                <TbPlus aria-hidden="true" />
              </Button>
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

function FeaturedRow({ id, index, label, saving, canDrag, onRemove }: {
  id: string;
  index: number;
  label: string;
  saving: boolean;
  canDrag: boolean;
  onRemove: () => void;
}) {
  const { ref, handleRef } = useSortable({ id, index, disabled: !canDrag });
  return (
    <li ref={ref}>
      <div className="home-curation-row">
        <div className="home-curation-label">
          <Button ref={handleRef} className="home-curation-icon-button home-curation-handle" variant="text"
            disabled={!canDrag} aria-label={`Mover: ${label}`}>
            <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true">
              <path d="M4 5h10M4 9h10M4 13h10" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
            </svg>
          </Button>
          <span>{label}</span>
        </div>
        <Button className="home-curation-icon-button" variant="text" title="Remover"
          disabled={saving} aria-label={`Remover: ${label}`} onClick={onRemove}>
          <TbTrash aria-hidden="true" />
        </Button>
      </div>
    </li>
  );
}
