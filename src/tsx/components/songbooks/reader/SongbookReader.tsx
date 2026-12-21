import { Select } from "../../../atoms/Select";
import { Modal } from "../../../atoms/Modal";
import { Button } from "../../../atoms/Button";
import { Link } from "../../../atoms/Link";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ComponentType,
  type ReactNode,
  type RefObject,
} from "react";
import { Offcanvas, Spinner } from "react-bootstrap";
import { useSearchParams } from "react-router-dom";
import {
  BsBoxArrowUp,
  BsChevronDown,
  BsChevronLeft,
  BsChevronRight,
  BsDownload,
  BsFullscreen,
  BsFullscreenExit,
  BsSearch,
  BsX,
} from "react-icons/bs";
import { partsFor, printInstruments, type Instrument } from "../../../../../types/instrument";
import type { FingeringOrigin } from "../../../../../types/docs";
import { legacyTrumpetFor } from "../../../../lib/trumpetDuplex";
import type {
  NumberedSongbookItemViewModel,
  PartViewModel,
} from "../../../../../types/viewModels";
import {
  REMOVED_SCORES_NOTE,
  getScoreRevision,
  isSongbookSection,
} from "../../../../lib/songbook";
import type { MidiPlayerProps } from "../../audio/MidiPlayer";
import { PlaybackBand } from "../../scores/PlaybackBand";
import { ScoreSvgFrame } from "../../scores/ScoreSvgFrame";
import { usePartPlayback, type PageCursor } from "../../scores/usePartPlayback";
import { useScoreSvg } from "../../../../lib/useSvgUrl";
import "./SongbookReader.css";
import searchIcon from "../../../../assets/brand/search.svg";
import {
  instrumentLabel,
  partInstrumentLabel,
  readPreferredInstrument,
  storePreferredInstrument,
} from "../../../../lib/preferredInstrument";

interface Song {
  // Position among the songbook's openable scores, for prev/next.
  pos: number;
  number: number;
  title: string;
  composer: string;
  section: number;
  parts: PartViewModel[];
  legacyTrumpet?: PartViewModel;
}

const LEGACY_TRUMPET = "trompete-antigo";
type ReaderInstrument = Instrument | typeof LEGACY_TRUMPET;
const readerInstrumentLabel = (instrument: ReaderInstrument) =>
  instrument === LEGACY_TRUMPET ? "Trompete (pirata antigo)" : instrumentLabel(instrument);

const readingPart = (song: Song, instrument: ReaderInstrument) =>
  instrument === LEGACY_TRUMPET ? song.legacyTrumpet : partsFor(song.parts, instrument)[0];

type Entry =
  | { kind: "song"; song: Song }
  | { kind: "deleted"; number: number; title: string; composer: string };

interface Group {
  // Scores listed before the first section have no title.
  title: string | null;
  entries: Entry[];
}

function buildBook(items: NumberedSongbookItemViewModel[], fingeringOrigin?: FingeringOrigin) {
  const groups: Group[] = [];
  const songs: Song[] = [];
  const current = () => {
    if (groups.length === 0) {
      groups.push({ title: null, entries: [] });
    }
    return groups[groups.length - 1];
  };
  for (const item of items) {
    if (isSongbookSection(item)) {
      groups.push({ title: item.title, entries: [] });
      continue;
    }
    if (item.deleted) {
      current().entries.push({
        kind: "deleted",
        number: item.index,
        title: item.score.title,
        composer: item.score.composer,
      });
      continue;
    }
    const group = current();
    const parts = getScoreRevision(item).parts;
    const trumpet = partsFor(parts, "trompete").find((part) => legacyTrumpetFor(part, fingeringOrigin)?.svg.length);
    const song: Song = {
      pos: songs.length,
      number: item.index,
      title: item.score.title,
      composer: item.score.composer,
      section: groups.length - 1,
      parts,
      ...(trumpet?.legacyTrumpet ? { legacyTrumpet: { name: trumpet.name, instrument: trumpet.instrument, ...trumpet.legacyTrumpet } } : {}),
    };
    songs.push(song);
    group.entries.push({ kind: "song", song });
  }
  return { groups, songs };
}

const SONG_PARAM = "musica";
const BAR_HIDE_MS = 3500;
const MAX_ZOOM = 4;

// The primary pointer is a finger: phones and tablets, not laptops with a
// touchscreen.
const TOUCH_QUERY = "(pointer: coarse)";

function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState(
    () => typeof window !== "undefined" && window.matchMedia(query).matches,
  );
  useEffect(() => {
    const mql = window.matchMedia(query);
    const onChange = () => setMatches(mql.matches);
    onChange();
    mql.addEventListener("change", onChange);
    return () => mql.removeEventListener("change", onChange);
  }, [query]);
  return matches;
}

const normalize = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();

/**
 * The public way to read a songbook: an index with collapsible sections is the
 * landing view; opening a song shows its score for the chosen instrument,
 * always in landscape. The arrows change the song, a tap toggles the top bar,
 * pinch zooms. Phones show the score full screen and search through a drawer over
 * it; wide screens open the score in a landscape modal over the index. With a
 * MIDI player, the top bar plays the part and a yellow band follows it.
 */
export function SongbookReader({
  title,
  badges,
  items,
  fingeringOrigin,
  actions,
  pdfUrls,
  onDownloadPdf,
  MidiPlayer,
}: {
  title: string;
  badges?: ReactNode;
  items: NumberedSongbookItemViewModel[];
  fingeringOrigin?: FingeringOrigin;
  // Shown above the index title, e.g. the breadcrumb.
  actions?: ReactNode;
  // Published PDFs are direct links. Drafts and legacy books print locally.
  pdfUrls?: Partial<Record<Instrument, string>>;
  onDownloadPdf?: (instrument: Instrument) => Promise<void>;
  // Plays the open part from the top bar; without it there is no audio.
  MidiPlayer?: ComponentType<MidiPlayerProps>;
}) {
  const { groups, songs } = useMemo(() => buildBook(items, fingeringOrigin), [items, fingeringOrigin]);
  const instruments = useMemo(() => {
    const choices: ReaderInstrument[] = printInstruments.filter((i) => songs.some((s) => readingPart(s, i)));
    if (songs.some((s) => s.legacyTrumpet)) {choices.push(LEGACY_TRUMPET);}
    return choices;
  }, [songs]);

  const [params, setParams] = useSearchParams();
  const songParam = params.get(SONG_PARAM);
  const cur = songs.find((s) => String(s.number) === songParam) ?? null;

  const [selectedInstrument, setInstrumentState] = useState<ReaderInstrument | null>(readPreferredInstrument);
  const instrument = instruments.find((i) => i === selectedInstrument) ?? instruments[0] ?? null;
  const setInstrument = (i: ReaderInstrument) => {
    setInstrumentState(i);
    if (i !== LEGACY_TRUMPET) {storePreferredInstrument(i);}
  };

  const [query, setQuery] = useState("");
  const [collapsed, setCollapsed] = useState<Set<number>>(new Set());
  const [lastOpened, setLastOpened] = useState<number | null>(null);
  const [drawer, setDrawer] = useState(false);
  const [bar, setBar] = useState(true);
  // Full screen shows the whole page; otherwise the page fills the width.
  const [fit, setFit] = useState<"w" | "h">("w");
  const [fullscreen, setFullscreen] = useState(false);
  const [homeScreenHelp, setHomeScreenHelp] = useState(false);

  const rootRef = useRef<HTMLDivElement>(null);
  // Wide screens: the modal's bar and score, the part that goes full screen.
  const modalScoreRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  // The score's scroll area mounts in the page on phones and in a modal on
  // wide screens, so gestures attach through a callback ref.
  const paperRef = useRef<HTMLDivElement | null>(null);
  const [paperEl, setPaperEl] = useState<HTMLDivElement | null>(null);
  const attachPaper = useCallback((el: HTMLDivElement | null) => {
    paperRef.current = el;
    // A freshly mounted score starts unzoomed.
    zoomRef.current = 1;
    setPaperEl(el);
  }, []);
  const drawerInputRef = useRef<HTMLInputElement>(null);
  const drawerListRef = useRef<HTMLDivElement>(null);
  const indexListRef = useRef<HTMLElement>(null);

  const [size, setSize] = useState({ w: 0, h: 0 });
  useLayoutEffect(() => {
    const el = rootRef.current;
    if (!el) {
      return;
    }
    const measure = () => setSize({ w: el.offsetWidth, h: el.offsetHeight });
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Where the reader starts below the app's navbar.
  const [top, setTop] = useState(0);
  const [viewportH, setViewportH] = useState(() =>
    typeof window === "undefined" ? 0 : window.innerHeight,
  );
  useEffect(() => {
    const onResize = () => setViewportH(window.innerHeight);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  // Desktop only: tablets get the phone layout (full-screen score, no modal)
  // whatever their size. Measured against the viewport below the navbar,
  // since the index grows with its songs.
  const touch = useMediaQuery(TOUCH_QUERY);
  const wide =
    !touch && size.w >= 900 && size.w > Math.max(360, viewportH - top);
  // On phones and tablets the open score takes the whole screen.
  const immersive = !wide && cur !== null;
  const rotated = immersive && size.h > size.w;

  useLayoutEffect(() => {
    if (!immersive && rootRef.current) {
      setTop(rootRef.current.getBoundingClientRect().top + window.scrollY);
    }
  }, [immersive]);

  const openSong = useCallback(
    (song: Song, replace = false) => {
      setParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          next.set(SONG_PARAM, String(song.number));
          return next;
        },
        { replace },
      );
      setDrawer(false);
    },
    [setParams],
  );

  const closeSong = () =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.delete(SONG_PARAM);
        return next;
      },
      { replace: true },
    );

  const go = useCallback(
    (delta: number) => {
      if (!cur) {
        return;
      }
      const next = songs[cur.pos + delta];
      if (next) {
        openSong(next, true);
      }
    },
    [cur, songs, openSong],
  );

  // Full screen. Phones and tablets put the whole reader on the screen (it
  // already shows only the score); wide screens, the modal's bar and score.
  useEffect(() => {
    const onChange = () => setFullscreen(fullscreenElement() !== null);
    document.addEventListener("fullscreenchange", onChange);
    document.addEventListener("webkitfullscreenchange", onChange);
    return () => {
      document.removeEventListener("fullscreenchange", onChange);
      document.removeEventListener("webkitfullscreenchange", onChange);
    };
  }, []);
  const toggleFullscreen = () => {
    if (fullscreenElement()) {
      exitFullscreen();
      return;
    }
    const target = wide ? modalScoreRef.current : rootRef.current;
    if (target) {
      enterFullscreen(target);
    }
  };
  // Leaving the score leaves full screen too.
  useEffect(() => {
    if (cur === null && fullscreenElement()) {
      exitFullscreen();
    }
  }, [cur]);
  useEffect(
    () => () => {
      if (fullscreenElement()) {
        exitFullscreen();
      }
    },
    [],
  );
  // In full screen, fit the page's width or height, whichever shows all of it.
  useEffect(() => {
    const paper = paperEl;
    if (!fullscreen || !paper) {
      setFit("w");
      return;
    }
    const measure = () => {
      const img = paper.querySelector("img");
      const ratio = img?.naturalWidth
        ? img.naturalWidth / img.naturalHeight
        : PAGE_RATIO;
      setFit(paper.clientWidth / paper.clientHeight > ratio ? "h" : "w");
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(paper);
    paper.addEventListener("load", measure, true);
    return () => {
      ro.disconnect();
      paper.removeEventListener("load", measure, true);
    };
  }, [fullscreen, paperEl]);

  // Top bar: hides itself on phones a moment after it's shown.
  const hideTimer = useRef<number>();
  const wideRef = useRef(wide);
  wideRef.current = wide;
  const hideSoon = useCallback(() => {
    window.clearTimeout(hideTimer.current);
    if (!wideRef.current) {
      hideTimer.current = window.setTimeout(() => setBar(false), BAR_HIDE_MS);
    }
  }, []);
  useEffect(() => () => window.clearTimeout(hideTimer.current), []);

  // Zoom is applied straight to the DOM so pinch can keep its focal point in
  // place within the same frame.
  const zoomRef = useRef(1);
  const setZoom = useCallback((z: number, focus?: [number, number]) => {
    const paper = paperRef.current;
    if (!paper) {
      return;
    }
    const scale = z / zoomRef.current;
    const left = paper.scrollLeft;
    const top = paper.scrollTop;
    zoomRef.current = z;
    paper.style.setProperty("--reader-zoom", String(z));
    if (focus) {
      paper.scrollLeft = (left + focus[0]) * scale - focus[0];
      paper.scrollTop = (top + focus[1]) * scale - focus[1];
    }
  }, []);
  // A new fit starts unzoomed.
  useEffect(() => setZoom(1), [fit, setZoom]);

  const curNumber = cur?.number ?? null;
  const curSection = cur?.section ?? null;
  useEffect(() => {
    if (curNumber === null) {
      return;
    }
    setLastOpened(curNumber);
    setCollapsed((prev) => {
      if (curSection === null || !prev.has(curSection)) {
        return prev;
      }
      const next = new Set(prev);
      next.delete(curSection);
      return next;
    });
    setZoom(1);
    if (paperRef.current) {
      paperRef.current.scrollTop = 0;
      paperRef.current.scrollLeft = 0;
    }
    setBar(true);
    hideSoon();
  }, [curNumber, curSection, setZoom, hideSoon]);

  // Back on the index, keep the last opened song in view. The index scrolls
  // with the page, so move it only if the song is off screen.
  useEffect(() => {
    if (curNumber === null) {
      scrollToCurrent(indexListRef.current, true);
    }
  }, [curNumber]);

  // Gestures. Handlers read the latest values through a ref so the listeners
  // stay attached for as long as the score is open.
  // When the last pinch ended: its lifted fingers aren't a tap.
  const lastPinch = useRef(0);
  const live = useRef({ rotated, setZoom });
  live.current = { rotated, setZoom };
  const hasCur = cur !== null;
  useEffect(() => {
    const paper = paperEl;
    if (!paper) {
      return;
    }
    let pinch: { d: number; z: number } | null = null;

    const local = (cx: number, cy: number): [number, number] => {
      const r = paper.getBoundingClientRect();
      return live.current.rotated
        ? [cy - r.top, r.right - cx]
        : [cx - r.left, cy - r.top];
    };
    const dist = (t: TouchList) =>
      Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
    const mid = (t: TouchList) =>
      local(
        (t[0].clientX + t[1].clientX) / 2,
        (t[0].clientY + t[1].clientY) / 2,
      );
    const clampZoom = (z: number) => Math.max(1, Math.min(MAX_ZOOM, z));

    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length === 2) {
        pinch = { d: dist(e.touches), z: zoomRef.current };
      }
    };
    const onTouchMove = (e: TouchEvent) => {
      if (!pinch || e.touches.length !== 2) {
        return;
      }
      e.preventDefault();
      live.current.setZoom(
        clampZoom((pinch.z * dist(e.touches)) / pinch.d),
        mid(e.touches),
      );
    };
    const onTouchEnd = (e: TouchEvent) => {
      if (pinch) {
        lastPinch.current = Date.now();
        if (e.touches.length === 0) {
          pinch = null;
        }
      }
    };
    const onTouchCancel = () => {
      pinch = null;
    };
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey) {
        return;
      }
      e.preventDefault();
      live.current.setZoom(
        clampZoom(zoomRef.current * Math.exp(-e.deltaY * 0.01)),
        local(e.clientX, e.clientY),
      );
    };
    const onGestureStart = (e: Event) => e.preventDefault();

    paper.addEventListener("touchstart", onTouchStart, { passive: true });
    paper.addEventListener("touchmove", onTouchMove, { passive: false });
    paper.addEventListener("touchend", onTouchEnd, { passive: true });
    paper.addEventListener("touchcancel", onTouchCancel);
    paper.addEventListener("wheel", onWheel, { passive: false });
    paper.addEventListener("gesturestart", onGestureStart);
    return () => {
      paper.removeEventListener("touchstart", onTouchStart);
      paper.removeEventListener("touchmove", onTouchMove);
      paper.removeEventListener("touchend", onTouchEnd);
      paper.removeEventListener("touchcancel", onTouchCancel);
      paper.removeEventListener("wheel", onWheel);
      paper.removeEventListener("gesturestart", onGestureStart);
    };
  }, [paperEl]);

  // Arrow keys turn the page.
  useEffect(() => {
    if (!hasCur) {
      return;
    }
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      // The player's seek bar is in its shadow root: events come from the host.
      if (drawer || target.closest("input, select, textarea, midi-player")) {
        return;
      }
      if (e.key === "ArrowRight") {
        go(1);
      } else if (e.key === "ArrowLeft") {
        go(-1);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [hasCur, drawer, go]);

  const handlePaperClick = () => {
    if (wide || Date.now() - lastPinch.current < 400) {
      return;
    }
    const show = !bar;
    setBar(show);
    if (show) {
      hideSoon();
    } else {
      window.clearTimeout(hideTimer.current);
    }
  };

  const openDrawer = () => {
    window.clearTimeout(hideTimer.current);
    setDrawer(true);
  };
  const closeDrawer = () => {
    setDrawer(false);
    hideSoon();
  };

  const toggleSection = (i: number) =>
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(i)) {
        next.delete(i);
      } else {
        next.add(i);
      }
      return next;
    });

  const [pdfBusy, setPdfBusy] = useState(false);
  const [pdfError, setPdfError] = useState("");
  const downloadPdf = async () => {
    if (!onDownloadPdf || !instrument || instrument === LEGACY_TRUMPET) {
      return;
    }
    setPdfBusy(true);
    setPdfError("");
    try {
      await onDownloadPdf(instrument);
    } catch {
      setPdfError("Não foi possível gerar o PDF. Tente novamente.");
    } finally {
      setPdfBusy(false);
    }
  };
  const storedPdf = instrument && instrument !== LEGACY_TRUMPET && pdfUrls?.[instrument];
  const pdfButton = instrument && storedPdf ? (
    <Link
      to={storedPdf}
      reloadDocument
      download
      size="sm"
      className="reader-pdf"
      aria-label={`Baixar PDF de ${instrumentLabel(instrument)}`}
    >
      <BsDownload aria-hidden /> PDF
    </Link>
  ) : onDownloadPdf && instrument && instrument !== LEGACY_TRUMPET && (
    <Button
      size="sm"
      variant="secondary"
      className="reader-pdf"
      disabled={pdfBusy}
      onClick={() => void downloadPdf()}
      aria-label={`Baixar PDF de ${instrumentLabel(instrument)}`}
    >
      {pdfBusy ? (
        <>
          <Spinner animation="border" size="sm" aria-hidden /> Gerando…
        </>
      ) : (
        <>
          <BsDownload aria-hidden /> PDF
        </>
      )}
    </Button>
  );

  const index = (
    inputRef?: RefObject<HTMLInputElement>,
    onClose?: () => void,
  ) => (
    <SongIndex
      title={title}
      badges={badges}
      groups={groups}
      songs={songs}
      highlighted={cur?.number ?? lastOpened}
      query={query}
      onQuery={setQuery}
      instrument={instrument}
      instruments={instruments}
      onInstrument={setInstrument}
      collapsed={collapsed}
      onToggleSection={toggleSection}
      onOpen={(song) => openSong(song)}
      onClose={onClose}
      actions={onClose ? undefined : actions}
      pdf={onClose ? undefined : pdfButton}
      pdfError={onClose ? undefined : pdfError}
      inputRef={inputRef}
    />
  );

  const barShown = wide || bar;
  const showIndex = wide || cur === null;
  // Keeps the modal's content while it fades out after closing.
  const modalSong =
    cur ?? songs.find((s) => s.number === lastOpened) ?? null;

  // The part on screen, and its playback with the band.
  const shownSong = wide ? modalSong : cur;
  const shownPart =
    shownSong && instrument ? readingPart(shownSong, instrument) : undefined;
  const playback = usePartPlayback({
    midiUrl: shownPart?.midi || null,
    playback: shownPart?.playback && {
      midiUrl: shownPart.playback.midi,
      timingUrl: shownPart.playback.timing,
    },
  });

  // Keeps the band's system in view: centred when it moves to another one.
  const cursorSystem = playback.cursorSystem;
  useEffect(() => {
    const paper = paperRef.current;
    const band = paper?.querySelector<HTMLElement>(
      '[data-testid="playback-cursor"]',
    );
    if (cursorSystem === null || !paper || !band) {
      return;
    }
    // Layout offsets, not screen boxes: the stage may be rotated.
    let top = 0;
    let left = 0;
    for (
      let el: HTMLElement | null = band;
      el && el !== paper;
      el = el.offsetParent as HTMLElement | null
    ) {
      top += el.offsetTop;
      left += el.offsetLeft;
    }
    const behavior = window.matchMedia("(prefers-reduced-motion: reduce)")
      .matches
      ? "auto"
      : "smooth";
    const outside =
      left < paper.scrollLeft ||
      left + band.offsetWidth > paper.scrollLeft + paper.clientWidth;
    paper.scrollTo({
      top: top + band.offsetHeight / 2 - paper.clientHeight / 2,
      left: outside
        ? left + band.offsetWidth / 2 - paper.clientWidth / 2
        : paper.scrollLeft,
      behavior,
    });
  }, [cursorSystem]);

  const player =
    MidiPlayer &&
    shownPart &&
    (playback.loading ? (
      <div className="reader-player">
        <MidiPlayer src="" />
      </div>
    ) : (
      playback.playerUrl && (
        <div className="reader-player">
          <MidiPlayer
            key={playback.playerUrl}
            src={playback.playerUrl}
            onPlaybackTime={playback.onPlaybackTime}
          />
        </div>
      )
    ));

  const sheet = (song: Song) => {
    const part = instrument
      ? readingPart(song, instrument)
      : undefined;
    if (!part) {
      return (
        <p className="reader-missing">
          {instrument
            ? `Esta música não tem parte de ${readerInstrumentLabel(instrument)}.`
            : "Esta música não tem partes."}
        </p>
      );
    }
    return (
      <div className={`reader-sheet fit-${fit}`}>
        {part.svg.map((url, i) => (
          <ReaderPage
            key={url}
            url={url}
            alt={
              i === 0
                ? `Partitura de ${song.title}, ${partInstrumentLabel(part.instrument)}`
                : `${song.title}, página ${i + 1}`
            }
            {...(part === shownPart && playback.timed
              ? {
                  activeNotes: playback.activeNotes,
                  cursor: playback.cursorOnPage(i),
                  onMeasure: (doc: Document) => playback.measurePage?.(i, doc),
                }
              : {})}
          />
        ))}
      </div>
    );
  };

  const songTitle = (song: Song, id?: string) => (
    <div className="reader-bar-title">
      <b id={id}>
        {song.number} · {song.title}
      </b>
      <span>
        {[
          groups[song.section]?.title,
          instrument && readerInstrumentLabel(instrument),
        ]
          .filter(Boolean)
          .join(" · ")}
      </span>
    </div>
  );

  const pager = (song: Song) => (
    <>
      <Button
        variant="text"
        className="reader-icon"
        aria-label="Música anterior"
        disabled={song.pos === 0}
        onClick={() => go(-1)}
      >
        <BsChevronLeft />
      </Button>
      <span className="reader-count">
        {song.pos + 1}/{songs.length}
      </span>
      <Button
        variant="text"
        className="reader-icon"
        aria-label="Próxima música"
        disabled={song.pos === songs.length - 1}
        onClick={() => go(1)}
      >
        <BsChevronRight />
      </Button>
      {canFullscreen() ? (
        <Button
          variant="text"
          className="reader-icon"
          aria-label={fullscreen ? "Sair da tela cheia" : "Tela cheia"}
          aria-pressed={fullscreen}
          onClick={toggleFullscreen}
        >
          {fullscreen ? <BsFullscreenExit /> : <BsFullscreen />}
        </Button>
      ) : (
        IPHONE &&
        !isStandalone() && (
          <Button
            variant="text"
            className="reader-icon"
            aria-label="Tela cheia"
            aria-haspopup="dialog"
            onClick={() => setHomeScreenHelp(true)}
          >
            <BsFullscreen />
          </Button>
        )
      )}
    </>
  );

  return (
    <div
      ref={rootRef}
      className={[
        "reader",
        wide ? "wide" : "narrow",
        immersive ? "immersive" : "",
      ].join(" ")}
      // The index flows with the page, so the footer comes after the last
      // song; wide screens open the score in a modal over it.
    >
      {showIndex && (
        <aside className="reader-index" ref={indexListRef}>
          {index()}
        </aside>
      )}
      {!wide && cur && (
        <div className="reader-main">
          <div
            ref={stageRef}
            className={`reader-stage${barShown ? " bar-shown" : ""}`}
            style={
              rotated
                ? {
                    inset: "auto",
                    left: size.w,
                    top: 0,
                    width: size.h,
                    height: size.w,
                    transform: "rotate(90deg)",
                    transformOrigin: "0 0",
                  }
                : undefined
            }
          >
            <div
              ref={attachPaper}
              className="reader-paper"
              onClick={handlePaperClick}
            >
              {sheet(cur)}
            </div>
            <div className={`reader-bar${barShown ? "" : " hidden"}`}>
              <Button
                variant="text"
                className="reader-icon"
                aria-label="Voltar ao índice"
                onClick={closeSong}
              >
                <BsChevronLeft />
              </Button>
              <Button
                variant="text"
                className="reader-icon"
                aria-label="Buscar música"
                onClick={openDrawer}
              >
                <BsSearch />
              </Button>
              {songTitle(cur)}
              {player}
              {pager(cur)}
            </div>
            <Offcanvas
              show={drawer}
              onHide={closeDrawer}
              placement="start"
              container={stageRef}
              className="reader-drawer"
              aria-label="Índice"
              onEntered={() => {
                scrollToCurrent(drawerListRef.current);
                drawerInputRef.current?.focus({ preventScroll: true });
              }}
            >
              <div className="reader-drawer-body" ref={drawerListRef}>
                {index(drawerInputRef, closeDrawer)}
              </div>
            </Offcanvas>
          </div>
        </div>
      )}
      {wide && (
        <Modal
          show={cur !== null}
          onHide={closeSong}
          centered
          dialogClassName="reader-modal"
          aria-labelledby="reader-modal-title"
        >
          {modalSong && (
            <div ref={modalScoreRef} className="reader-modal-score">
              <div className="reader-bar static">
                {songTitle(modalSong, "reader-modal-title")}
                {player}
                {pager(modalSong)}
                <Button
                  variant="text"
                  className="reader-icon"
                  aria-label="Fechar partitura"
                  onClick={closeSong}
                >
                  <BsX />
                </Button>
              </div>
              <div className="reader-stage">
                <div ref={attachPaper} className="reader-paper">
                  {sheet(modalSong)}
                </div>
              </div>
            </div>
          )}
        </Modal>
      )}
      <Modal
        show={homeScreenHelp}
        onHide={() => setHomeScreenHelp(false)}
        centered
        className="reader-home-screen"
        aria-labelledby="reader-home-screen-title"
      >
        <Modal.Header closeButton closeLabel="Fechar">
          <Modal.Title id="reader-home-screen-title">
            Partituras em tela cheia
          </Modal.Title>
        </Modal.Header>
        <Modal.Body>
          <p>
            Adicione o cadern.in à sua tela de início para poder acessar as
            partituras em tela cheia. É fácil:
          </p>
          <ol className="mb-0">
            <li>
              Clique em <b>Compartilhar</b>{" "}
              <BsBoxArrowUp aria-label="(o quadrado com a seta para cima)" />{" "}
              no navegador.
            </li>
            <li>
              Escolha <b>Adicionar à Tela de Início</b>.
            </li>
            <li>Entre pelo novo ícone na tela de início.</li>
          </ol>
        </Modal.Body>
        <Modal.Footer>
          <Button onClick={() => setHomeScreenHelp(false)}>Entendi</Button>
        </Modal.Footer>
      </Modal>
    </div>
  );
}

// Score pages are about 1.75 times as wide as tall.
const PAGE_RATIO = 1.75;

// iPhones allow full screen only for videos, in every browser (they all use
// Safari's engine). Opened from the home screen, the site has no browser bars.
const IPHONE =
  typeof navigator !== "undefined" && /iPhone|iPod/.test(navigator.userAgent);

function isStandalone() {
  return (
    (navigator as Navigator & { standalone?: boolean }).standalone === true ||
    window.matchMedia("(display-mode: standalone)").matches
  );
}

// Safari before 16.4 only has the prefixed full screen API.
type WebkitDocument = Document & {
  webkitFullscreenEnabled?: boolean;
  webkitFullscreenElement?: Element | null;
  webkitExitFullscreen?: () => void;
};

function canFullscreen() {
  const doc = document as WebkitDocument;
  return Boolean(doc.fullscreenEnabled || doc.webkitFullscreenEnabled);
}

function fullscreenElement() {
  const doc = document as WebkitDocument;
  return doc.fullscreenElement ?? doc.webkitFullscreenElement ?? null;
}

function enterFullscreen(el: HTMLElement) {
  const webkit = el as HTMLElement & { webkitRequestFullscreen?: () => void };
  if (el.requestFullscreen) {
    void el.requestFullscreen().catch(() => undefined);
  } else {
    webkit.webkitRequestFullscreen?.();
  }
}

function exitFullscreen() {
  const doc = document as WebkitDocument;
  if (doc.exitFullscreen) {
    void doc.exitFullscreen().catch(() => undefined);
  } else {
    doc.webkitExitFullscreen?.();
  }
}

function scrollToCurrent(container: HTMLElement | null, ifHidden = false) {
  const row = container?.querySelector('[aria-current="true"]');
  if (!row) {
    return;
  }
  if (ifHidden) {
    const { top, bottom } = row.getBoundingClientRect();
    if (top >= 0 && bottom <= window.innerHeight) {
      return;
    }
  }
  row.scrollIntoView({ block: "center" });
}

function SongIndex({
  title,
  badges,
  groups,
  songs,
  highlighted,
  query,
  onQuery,
  instrument,
  instruments,
  onInstrument,
  collapsed,
  onToggleSection,
  onOpen,
  onClose,
  actions,
  pdf,
  pdfError,
  inputRef,
}: {
  title: string;
  badges?: ReactNode;
  groups: Group[];
  songs: Song[];
  highlighted: number | null;
  query: string;
  onQuery: (q: string) => void;
  instrument: ReaderInstrument | null;
  instruments: ReaderInstrument[];
  onInstrument: (i: ReaderInstrument) => void;
  collapsed: Set<number>;
  onToggleSection: (i: number) => void;
  onOpen: (song: Song) => void;
  onClose?: () => void;
  actions?: ReactNode;
  // Download button, shown after the instrument menu.
  pdf?: ReactNode;
  pdfError?: string;
  inputRef?: RefObject<HTMLInputElement>;
}) {
  const q = query.trim();
  const nq = normalize(q);
  const anyDeleted = groups.some((g) =>
    g.entries.some((e) => e.kind === "deleted"),
  );

  const row = (song: Song, showSection: boolean) => (
    <button
      key={song.number}
      type="button"
      className="reader-row"
      aria-current={song.number === highlighted}
      onClick={() => onOpen(song)}
    >
      <span className="reader-row-n">{song.number}</span>
      <span className="reader-row-details">
        <span className="reader-row-t">{song.title}</span>
        {song.composer && <span className="reader-row-meta">{song.composer}</span>}
      </span>
      {showSection && groups[song.section].title && (
        <span className="reader-row-s">{groups[song.section].title}</span>
      )}
    </button>
  );

  let list: ReactNode;
  if (q) {
    const results = songs.filter(
      (s) =>
        normalize(s.title).includes(nq) ||
        normalize(s.composer).includes(nq) ||
        String(s.number).startsWith(q),
    );
    list = results.length ? (
      <div className="reader-rows">{results.map((s) => row(s, true))}</div>
    ) : (
      <p className="reader-none">
        Nenhuma música encontrada para “{q}”. Tente um número ou parte do nome.
      </p>
    );
  } else {
    list = groups.map((group, i) => {
      const open = !collapsed.has(i);
      const rows = (
        <div className="reader-rows">
          {group.entries.map((entry) =>
            entry.kind === "song" ? (
              row(entry.song, false)
            ) : (
              <div key={`d-${entry.number}`} className="reader-row deleted">
                <span className="reader-row-n">{entry.number}</span>
                <span className="reader-row-details">
                  <s className="reader-row-t">{entry.title}</s>
                  {entry.composer && <span className="reader-row-meta">{entry.composer}</span>}
                </span>
              </div>
            ),
          )}
        </div>
      );
      if (group.title === null) {
        return <section key={i}>{rows}</section>;
      }
      return (
        <section key={i}>
          <button
            type="button"
            className="reader-section"
            aria-expanded={open}
            onClick={() => onToggleSection(i)}
          >
            <BsChevronDown aria-hidden />
            <span>{group.title}</span>
            <em>{group.entries.length}</em>
          </button>
          {open && rows}
        </section>
      );
    });
  }

  return (
    <>
      {/* Outside the sticky head, so it scrolls away with the site header. */}
      {actions && <div className="reader-index-actions small">{actions}</div>}
      <div className="reader-index-head">
        <div className="d-flex align-items-center gap-2 mb-2">
          {/* The title takes the free space, so the controls after it stay at
              the right. */}
          <div className="reader-index-title-group">
            <h1 className="reader-index-title">{title}</h1>
          </div>
          {badges}
          {instruments.length > 0 && instrument && (
            <Select
              size="sm"
              className="w-auto"
              aria-label="Instrumento"
              value={instrument}
              onChange={(e) => onInstrument(e.target.value as ReaderInstrument)}
            >
              {instruments.map((i) => (
                <option key={i} value={i}>
                  {readerInstrumentLabel(i)}
                </option>
              ))}
            </Select>
          )}
          {pdf}
          {onClose && (
            <Button
              variant="text"
              className="reader-icon"
              aria-label="Fechar"
              onClick={onClose}
            >
              <BsX />
            </Button>
          )}
        </div>
        {/* The home page's search box. */}
        <label className="reader-search">
          <img src={searchIcon} alt="" className="reader-search-icon" />
          <span className="visually-hidden">Buscar música</span>
          <input
            ref={inputRef}
            type="search"
            placeholder="Buscar por nome ou número"
            autoComplete="off"
            value={query}
            onChange={(e) => onQuery(e.target.value)}
          />
        </label>
        {pdfError && (
          <div className="text-danger small mt-2" role="alert">
            {pdfError}
          </div>
        )}
      </div>
      {list}
      {anyDeleted && !q && (
        <p className="reader-none small">{REMOVED_SCORES_NOTE}</p>
      )}
    </>
  );
}

/**
 * One page of a part; library pages get their shared text fonts back
 * (useSvgUrl). While the part can play with the band, the page is also drawn
 * in a frame, for the notes playing and for measuring where the band goes.
 */
function ReaderPage({
  url,
  alt,
  activeNotes,
  cursor,
  onMeasure,
}: {
  url: string;
  alt: string;
  activeNotes?: readonly string[];
  cursor?: PageCursor;
  // Called when the frame is drawn, and again when the page is resized.
  onMeasure?: (doc: Document) => void;
}) {
  const timed = !!onMeasure;
  const shown = useScoreSvg(url, timed);
  const [readyMarkup, setReadyMarkup] = useState<string>();
  const frameReady = timed && !!shown.markup && readyMarkup === shown.markup;
  const container = useRef<HTMLDivElement>(null);
  const frameDoc = useRef<Document | null>(null);
  const measure = useRef(onMeasure);
  measure.current = onMeasure;

  // Zoom and fit resize the page: measure again, at most once a frame.
  useEffect(() => {
    const element = container.current;
    if (!element || !timed) {
      return;
    }
    let frame = 0;
    let size = "";
    const observer = new ResizeObserver(() => {
      const next = `${element.clientWidth}x${element.clientHeight}`;
      if (next === size) {
        return;
      }
      size = next;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        if (frameDoc.current) {
          measure.current?.(frameDoc.current);
        }
      });
    });
    observer.observe(element);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, [timed]);

  return (
    <div ref={container} className="reader-page">
      <img
        src={shown.url}
        alt={alt}
        draggable={false}
        style={frameReady ? { visibility: "hidden" } : undefined}
      />
      {timed && shown.markup && (
        <ScoreSvgFrame
          svg={shown.markup}
          label={alt}
          activeNotes={activeNotes}
          tabIndex={-1}
          className="reader-page-frame"
          onReady={(doc) => {
            frameDoc.current = doc;
            setReadyMarkup(shown.markup);
            measure.current?.(doc);
          }}
          style={{ visibility: frameReady ? "visible" : "hidden" }}
        />
      )}
      {frameReady && cursor && <PlaybackBand {...cursor} />}
    </div>
  );
}
