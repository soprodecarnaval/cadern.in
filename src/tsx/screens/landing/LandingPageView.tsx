import { Button } from "../../atoms/Button";
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { Accordion, Dropdown } from "react-bootstrap";
import { Link } from "react-router-dom";

import { PlaceholderCover } from "../../components/songbooks/PlaceholderCover";
import type { SongbookDoc } from "../../../../types/docs";
import { ARTICLES_PATH, type ArticleCard } from "../../../articles";
import type { WithId } from "../../../lib/db";
import type { CollectionContextValue } from "../../../useCollectionContext";
import { initialsOf } from "../../../lib/displayName";
import {
  aboutPath,
  builderSearchPath,
  contributePath,
  exporterDownloadPath,
  helpPath,
  homeCurationPath,
  libraryPath,
  publicSongbookPath,
  projectsPath,
  ROUTE_PATTERNS,
  scorePath,
  siteAdminPath,
} from "../../../lib/routes";
import { ArticleCards } from "../articles/ArticleCards";
import type { ProfileTab } from "../account/ProfileModalView";

import arrowNext from "../../../assets/brand/arrow-next.svg";
import arrowPrev from "../../../assets/brand/arrow-prev.svg";
import chevronRight from "../../../assets/brand/chevron-right.svg";
import sunBeloHorizonte from "../../../assets/brand/sun-belo-horizonte.svg";
import instagram from "../../../assets/brand/instagram.svg";
import logoWhite from "../../../assets/brand/logo-white.svg";
import logo from "../../../assets/brand/logo.svg";
import search from "../../../assets/brand/search.svg";
import { ANALYTICS_PROVIDERS } from "../../../featureFlags";
import { requestConsentPrompt } from "../../../lib/analytics/consent";
import "./LandingPage.css";

export type LandingArticle = ArticleCard;

/** A published songbook and, when it has one, a cover image to show. */
/** A featured songbook and, once loaded, its cover. `coversLoaded` tells a
    songbook without a cover from one whose cover is still loading. */
export type LandingSongbook = WithId<SongbookDoc> & {
  coverUrl?: string;
  coversLoaded?: boolean;
};

export type LandingSongbooks =
  | { status: "loading" }
  | { status: "error" }
  | { status: "ready"; items: LandingSongbook[] };

// Pages the design links to that don't exist yet. They fall through to the
// "not found" page until they're built.
const PLANNED = {
  carnaval: "/2027",
  favoritos: "/favoritos",
};

// Served as static HTML from /public, outside the router.
const STATIC = {
  plugin: "/plugin",
  instagram: "https://www.instagram.com/soprodecarnaval",
};

const MAX_SEARCH_RESULTS = 8;
const EXPORTER_ANCHOR = "exportador";

export function SectionTitle({
  id,
  children,
}: {
  id?: string;
  children: ReactNode;
}) {
  return (
    <h2 id={id} className="landing-section-title">
      {children}
    </h2>
  );
}

export function MoreLink({ to, children }: { to: string; children: ReactNode }) {
  return (
    <Link to={to} className="landing-more">
      +{children}
    </Link>
  );
}

export function LandingPageView({
  currentUser,
  collabEnabled,
  canManageSite = false,
  inboxCount,
  collection,
  songbooks,
  articles,
  onOpenUserModal,
  onSignOut,
}: {
  currentUser: import("firebase/auth").User | null;
  collabEnabled: boolean;
  canManageSite?: boolean;
  inboxCount: number;
  collection: CollectionContextValue;
  songbooks: LandingSongbooks;
  articles: LandingArticle[];
  onOpenUserModal: (tab?: ProfileTab) => void;
  onSignOut: () => void;
}) {
  // Every tool box starts closed; a link to "#exportador" opens that one.
  const [openTools, setOpenTools] = useState<string[]>(() =>
    window.location.hash === `#${EXPORTER_ANCHOR}` ? ["exporter"] : [],
  );
  useEffect(() => {
    if (window.location.hash === `#${EXPORTER_ANCHOR}`) {
      document
        .getElementById(EXPORTER_ANCHOR)
        ?.scrollIntoView({ block: "center" });
    }
  }, []);

  return (
    <div className="landing">
      <LandingHeader
        currentUser={currentUser}
        collabEnabled={collabEnabled}
        inboxCount={inboxCount}
        onOpenUserModal={onOpenUserModal}
        onSignOut={onSignOut}
      />
      <main className="landing-main">
        <LandingSearch collection={collection} />

        {/* TBD: restore when hero content is ready.
        <a className="landing-hero" href="/2026">
          <img
            src="/assets/home-hero-1340.webp"
            srcSet="/assets/home-hero-670.webp 670w, /assets/home-hero-1000.webp 1000w, /assets/home-hero-1340.webp 1340w"
            sizes="(min-width: 1440px) 1347px, 94vw"
            alt="Capa do caderninho do Carnaval BH 2026"
          />
        </a>
        */}

        <SongbookCarousel songbooks={songbooks} />
        <MoreLink to={libraryPath()}>biblioteca</MoreLink>
        {canManageSite && (
          <div className="d-flex flex-wrap gap-3 mt-2">
            <Link to={homeCurationPath()}>Editar destaques</Link>
            <Link to={siteAdminPath()}>Administração</Link>
          </div>
        )}

        <section className="landing-section">
          <SectionTitle>O que você vai fazer hoje?</SectionTitle>
          <div className="landing-actions">
            <ActionCard
              to={libraryPath()}
              title="Explorar a biblioteca"
              text="Encontre, consulte e baixe caderninhos prontos."
            />
            <ActionCard
              to={builderSearchPath()}
              title="Pesquisar músicas"
              text="Consulte, ouça, baixe ou estude partituras da nossa musicoteca."
            />
            <ActionCard
              to="/montar"
              title="Criar um novo caderninho"
              text="Crie um caderninho a partir das partituras existentes."
            />
            {collabEnabled &&
              (currentUser ? (
                <ActionCard
                  to={projectsPath()}
                  title="Colaborar em um projeto"
                  text="Colabore com outros musicistas na criação e revisão de novas partituras ou cadernos."
                />
              ) : (
                <ActionCard
                  onClick={() => onOpenUserModal()}
                  title="Colaborar em um projeto"
                  text="Colabore com outros musicistas na criação e revisão de novas partituras ou cadernos."
                />
              ))}
            <ActionCard
              to={contributePath()}
              title="Apoiar"
              text="Ajude o projeto cadern.in a colocar os blocos na rua!"
            />
          </div>
        </section>

        <section className="landing-section">
          <SectionTitle>Encontre ferramentas</SectionTitle>
          <Accordion
            className="landing-tools"
            activeKey={openTools}
            onSelect={(keys) =>
              setOpenTools(Array.isArray(keys) ? keys : keys ? [keys] : [])
            }
            alwaysOpen
          >
            <Accordion.Item eventKey="plugin">
              <Accordion.Header>
                Baixe a Extensão cadern.in para Musescore
              </Accordion.Header>
              <Accordion.Body>
                <p>
                  Formate suas partituras no padrão dos caderninhos direto no
                  Musescore, antes de enviá-las para o acervo.
                </p>
                <a className="btn btn-primary ds-button landing-cta" href={STATIC.plugin}>
                  Baixar
                </a>
              </Accordion.Body>
            </Accordion.Item>
            <Accordion.Item eventKey="exporter" id={EXPORTER_ANCHOR}>
              <Accordion.Header>
                Baixe o Exportador cadern.in para desktop
              </Accordion.Header>
              <Accordion.Body>
                <p>
                  E faça upload de novas partituras para seus projetos no
                  cadern.in. Disponível para Windows, Mac e Linux.
                </p>
                {/* The Exportador's page: its downloads for each system. */}
                <Link className="btn btn-primary ds-button landing-cta" to={exporterDownloadPath()}>
                  Baixar
                </Link>
              </Accordion.Body>
            </Accordion.Item>
          </Accordion>
        </section>

        {articles.length > 0 && (
          <section className="landing-section">
            <SectionTitle>Artigos</SectionTitle>
            <ArticleCards articles={articles.slice(0, 2)} />
            <MoreLink to={ARTICLES_PATH}>artigos</MoreLink>
          </section>
        )}
      </main>
      <LandingFooter
        currentUser={currentUser}
        collabEnabled={collabEnabled}
        onOpenUserModal={onOpenUserModal}
      />
    </div>
  );
}

function Logo({ inverted }: { inverted?: boolean }) {
  return (
    <Link to="/" className="landing-logo">
      <img src={inverted ? logoWhite : logo} alt="cadern.in" />
    </Link>
  );
}

export function LandingHeader({
  currentUser,
  collabEnabled,
  inboxCount,
  onOpenUserModal,
  onSignOut,
}: {
  currentUser: import("firebase/auth").User | null;
  collabEnabled: boolean;
  inboxCount: number;
  onOpenUserModal: (tab?: ProfileTab) => void;
  onSignOut: () => void;
}) {
  return (
    <header className="landing-header">
      <Logo />
      <nav className="landing-header-nav" aria-label="Principal">
        {/* Signed in: straight to your projects. */}
        {collabEnabled && currentUser && (
          <Link to={projectsPath()} className="landing-header-projects">Meus projetos</Link>
        )}
        <Link to={aboutPath()}>Sobre</Link>
        <Link to={contributePath()}>Apoie</Link>
        <Link to={helpPath()}>Ajuda</Link>
        {collabEnabled && (
          // Fixed height, so logging in doesn't move the page down.
          <div className="landing-auth">
            {currentUser ? (
              <AccountMenu
                user={currentUser}
                inboxCount={inboxCount}
                onOpenUserModal={onOpenUserModal}
                onSignOut={onSignOut}
              />
            ) : (
              <Button
                variant="secondary"
                className="landing-login"
                onClick={() => onOpenUserModal()}
              >
                Entrar
              </Button>
            )}
          </div>
        )}
      </nav>
    </header>
  );
}

function AccountMenu({
  user,
  inboxCount,
  onOpenUserModal,
  onSignOut,
}: {
  user: import("firebase/auth").User;
  inboxCount: number;
  onOpenUserModal: (tab?: ProfileTab) => void;
  onSignOut: () => void;
}) {
  const name = user.displayName ?? user.email ?? "Minha conta";
  return (
    <Dropdown align="end" className="landing-account">
      <Dropdown.Toggle
        as="button"
        className="landing-account-toggle"
        // The toggle shows the user's name: report it as "Conta".
        data-analytics-label="Conta"
      >
        <span className="landing-avatar" aria-hidden="true">
          {user.photoURL ? <img src={user.photoURL} alt="" /> : initialsOf(user)}
        </span>
        <span className="landing-account-name">{name}</span>
        {inboxCount > 0 && (
          <span className="landing-account-badge">
            {inboxCount}
            {/* In the toggle's accessible name, not just the visual badge. */}
            <span className="visually-hidden"> convites</span>
          </span>
        )}
      </Dropdown.Toggle>
      <Dropdown.Menu className="landing-account-menu">
        <Dropdown.Item as="button" onClick={() => onOpenUserModal("profile")}>
          Conta
        </Dropdown.Item>
        <Dropdown.Item as="button" onClick={() => onOpenUserModal("inbox")}>
          Convites{inboxCount > 0 && ` (${inboxCount})`}
        </Dropdown.Item>
        <Dropdown.Item as={Link} to={projectsPath()}>
          Meus Projetos
        </Dropdown.Item>
        {/* Hidden until the favorites page exists:
        <Dropdown.Item as={Link} to={PLANNED.favoritos}>
          Meus Favoritos
        </Dropdown.Item>
        */}
        <Dropdown.Item as="button" onClick={onSignOut}>
          Sair
        </Dropdown.Item>
      </Dropdown.Menu>
    </Dropdown>
  );
}

function LandingSearch({ collection }: { collection: CollectionContextValue }) {
  const [query, setQuery] = useState("");
  const trimmed = query.trim();
  const results = useMemo(
    () =>
      trimmed && collection.status === "ready"
        ? collection.search(trimmed).slice(0, MAX_SEARCH_RESULTS)
        : [],
    [trimmed, collection],
  );

  return (
    <div className="landing-search" role="search">
      <label className="landing-search-box">
        <img src={search} alt="" className="landing-search-icon" />
        <span className="visually-hidden">Pesquisar músicas</span>
        <input
          type="search"
          value={query}
          placeholder="Pesquise músicas, compositores, blocos…"
          onChange={(e) => setQuery(e.target.value)}
        />
      </label>
      {trimmed && (
        <div className="landing-search-results">
          {collection.status === "loading" && <p>Carregando o acervo…</p>}
          {collection.status === "error" && (
            <p>Não foi possível carregar o acervo.</p>
          )}
          {collection.status === "ready" && results.length === 0 && (
            <p>Nenhuma música encontrada.</p>
          )}
          {results.length > 0 && (
            <ul>
              {results.map((score) => (
                <li key={score.id}>
                  <Link to={scorePath(score.id)}>
                    <strong>{score.title}</strong>
                    <span>
                      {[score.composer, score.projectTitle]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

/** Published songbooks as notebooks in one scrolling row (home, Biblioteca). */
export function SongbookCarousel({ songbooks }: { songbooks: LandingSongbooks }) {
  const trackRef = useRef<HTMLDivElement>(null);
  const scroll = (direction: 1 | -1) => {
    const track = trackRef.current;
    if (track) {
      track.scrollBy({ left: direction * track.clientWidth * 0.8, behavior: "smooth" });
    }
  };

  if (songbooks.status === "error") {
    return (
      <p className="landing-carousel-message">
        Não foi possível carregar os cadernos.
      </p>
    );
  }
  if (songbooks.status === "ready" && songbooks.items.length === 0) {
    return (
      <p className="landing-carousel-message">
        Nenhum caderninho em destaque.
      </p>
    );
  }

  return (
    <div
      className="landing-carousel"
      role="region"
      aria-label="Cadernos publicados"
    >
      <div className="landing-carousel-track" ref={trackRef}>
        {songbooks.status === "loading"
          ? [0, 1, 2].map((i) => (
              <div key={i} className="landing-caderno is-loading" aria-hidden="true">
                <div className="landing-caderno-spiral" />
                <div className="landing-caderno-cover" />
              </div>
            ))
          : songbooks.items.map((songbook) => (
              <Link
                key={songbook.id}
                className="landing-caderno"
                to={publicSongbookPath(songbook.projectId, songbook.slug)}
                // The placeholder cover is hidden from screen readers.
                aria-label={
                  !songbook.coverUrl && songbook.coversLoaded
                    ? songbook.title
                    : undefined
                }
              >
                <div className="landing-caderno-spiral" />
                {songbook.coverUrl ? (
                  // With a cover, the title moves into the image's alt text
                  // and becomes a tooltip on hover.
                  <div className="landing-caderno-cover has-image">
                    <img src={songbook.coverUrl} alt={songbook.title} />
                    <span className="landing-caderno-tooltip">
                      {songbook.title}
                    </span>
                  </div>
                ) : songbook.coversLoaded ? (
                  <PlaceholderCover title={songbook.title} />
                ) : (
                  // Cover still loading.
                  <div className="landing-caderno-cover">
                    <span className="landing-caderno-title">
                      {songbook.title}
                    </span>
                  </div>
                )}
              </Link>
            ))}
      </div>
      <button
        type="button"
        className="landing-carousel-button is-prev"
        aria-label="Cadernos anteriores"
        onClick={() => scroll(-1)}
      >
        <img src={arrowPrev} alt="" />
      </button>
      <button
        type="button"
        className="landing-carousel-button is-next"
        aria-label="Próximos cadernos"
        onClick={() => scroll(1)}
      >
        <img src={arrowNext} alt="" />
      </button>
    </div>
  );
}

function ActionCard({
  title,
  text,
  ...target
}: {
  title: string;
  text: string;
} & ({ to: string } | { onClick: () => void })) {
  const className = "landing-action";
  const content = (
    <>
      <span className="landing-action-head">
        <h3>{title}</h3>
        <img src={chevronRight} alt="" className="landing-action-chevron" />
      </span>
      <p>{text}</p>
    </>
  );
  return "to" in target ? (
    <Link to={target.to} className={className}>
      {content}
    </Link>
  ) : (
    <button type="button" className={className} onClick={target.onClick}>
      {content}
    </button>
  );
}

export function LandingFooter({
  currentUser,
  collabEnabled,
  onOpenUserModal,
}: {
  currentUser: import("firebase/auth").User | null;
  collabEnabled: boolean;
  onOpenUserModal: () => void;
}) {
  return (
    <footer className="landing-footer">
      <div className="landing-footer-inner">
        <Logo inverted />
        <nav className="landing-footer-links" aria-label="Rodapé">
          <ul>
            <li><Link to={libraryPath()}>Biblioteca</Link></li>
            <li><Link to="/montar">Musicoteca</Link></li>
            <li><Link to="/montar">Criar caderninho</Link></li>
            <li><a href={STATIC.plugin}>Plugin Musescore</a></li>
          </ul>
          <ul>
            {collabEnabled && (
              <>
                <li>
                  <button type="button" onClick={() => onOpenUserModal()}>
                    Minha conta
                  </button>
                </li>
                <li>
                  {currentUser ? (
                    <Link to={projectsPath()}>Meus projetos</Link>
                  ) : (
                    <button type="button" onClick={() => onOpenUserModal()}>
                      Meus projetos
                    </button>
                  )}
                </li>
              </>
            )}
            <li><Link to={PLANNED.carnaval}>Carnaval 2027</Link></li>
            {/* The Exportador's own page: download it. */}
            <li><Link to={exporterDownloadPath()}>Exportador desktop</Link></li>
          </ul>
          <ul>
            <li><Link to={aboutPath()}>Sobre</Link></li>
            <li><Link to={contributePath()}>Apoie</Link></li>
            <li><Link to={helpPath()}>Ajuda</Link></li>
            <li><Link to={ARTICLES_PATH}>Artigos</Link></li>
            <li><a href={ROUTE_PATTERNS.changelog}>Novidades</a></li>
            {ANALYTICS_PROVIDERS.length > 0 && (
              <li>
                <button type="button" onClick={requestConsentPrompt}>
                  Privacidade
                </button>
              </li>
            )}
          </ul>
        </nav>
        <div className="landing-footer-row">
          <a href={STATIC.instagram} target="_blank" rel="noopener noreferrer" className="landing-footer-social">
            <img src={instagram} alt="" />
            /soprodecarnaval
          </a>
          <p className="landing-footer-made-in">
            <img src={sunBeloHorizonte} alt="" />
            <span>
              Feito
              <br />
              em BH
            </span>
          </p>
        </div>
      </div>
    </footer>
  );
}
