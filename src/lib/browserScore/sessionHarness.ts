// A browser-score session over a fake engine worker, for tests that run in a browser page
// (session.test.ts bundles this file and loads it in Chromium: the session needs a real DOM).
// The engine's metadata, MusicXML, MIDI and renderer answers are canned, so tests check what the
// session asks for and returns, not webmscore or Verovio.
import { strToU8 } from 'fflate';
import { createScoreLibrary, type Part, type ScoreLibrary, type ScoreSession } from './index';

const score = (parts: readonly { id: string; name: string; step: string }[]) => `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list>${parts.map(part => `<score-part id="${part.id}"><part-name>${part.name}</part-name><score-instrument id="${part.id}-I1"><instrument-name>${part.name}</instrument-name></score-instrument></score-part>`).join('')}</part-list>
  ${parts.map(part => `<part id="${part.id}"><measure number="1"><attributes><divisions>1</divisions></attributes><note><pitch><step>${part.step}</step><octave>3</octave></pitch><duration>4</duration><type>whole</type></note></measure></part>`).join('')}
</score-partwise>`;

/** The engine's full score: two parts, each one excerpt. */
export const ENGINE_XML = score([{ id: 'P1', name: 'Trompete', step: 'C' }, { id: 'P2', name: 'Tuba', step: 'D' }]);
/** The host's MusicXML: the engine's parts and two more. */
export const HOST_XML = score([{ id: 'P1', name: 'Trompete', step: 'C' }, { id: 'P2', name: 'Tuba', step: 'D' },
    { id: 'P3', name: 'Bombardino', step: 'E' }, { id: 'P4', name: 'Tuba em Eb', step: 'F' }]);
const METADATA = {
    parts: [{ name: 'Trompete', instrumentName: 'Trompete', isVisible: 'true' }, { name: 'Tuba', instrumentName: 'Tuba', isVisible: 'true' }],
    excerpts: [{ title: 'Trompete', parts: [{ name: 'Trompete', instrumentName: 'Trompete' }] }, { title: 'Tuba', parts: [{ name: 'Tuba', instrumentName: 'Tuba' }] }],
};
export const ENGINE_MIDI = [...strToU8('MThd'), 0, 0, 0, 6, 0, 1, 0, 1, 1, 224, ...strToU8('MTrk'), 0, 0, 0, 4, 0, 255, 47, 0];
/** What the fake renderer returns as a part's playback MIDI. */
export const PLAYBACK_MIDI = 'verovio-midi';

export type EngineCall = { method: string; params: unknown[] };
type Area = { widthMm: number; heightMm: number };

const sheetPage = (area: Area, musicXml: string) => {
    // The drawn page names the parts it was given, so tests can tell what was drawn.
    const names = Array.from(new DOMParser().parseFromString(musicXml, 'application/xml').querySelectorAll('part-name'), e => e.textContent).join(',');
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${area.widthMm} ${area.heightMm}"><desc>${names}</desc><rect x="0" y="0" width="1" height="1"/></svg>`;
};

function answer(method: string, params: unknown[]): unknown {
    switch (method) {
        case 'ready': case 'load': case 'destroy': return undefined;
        case 'metadata': return METADATA;
        case 'musicxml': return ENGINE_XML;
        case 'midi': return new Uint8Array(ENGINE_MIDI);
        case 'positions': return null;
        case 'renderSheet': {
            const [musicXml, area] = params as [string, Area];
            return { pages: [sheetPage(area, musicXml)], staffSpaceMm: 1.5, systems: 1, contentHeightMm: area.heightMm / 2, fingeringScale: 0.9,
                playback: { midi: btoa(PLAYBACK_MIDI), frames: [] } };
        }
        case 'measureSheet': return { pageCount: 1, staffSpaceMm: 1.5, fingeringScale: 0.9 };
        case 'renderMusicXml': {
            const [musicXml, page] = params as [string, Area];
            return { pages: [sheetPage(page, musicXml)], staffSpaceMm: 1.8 };
        }
        default: throw new Error(`Unexpected engine call ${method}`);
    }
}

const BASE = `${location.origin}/browser-score/`;
const ASSETS = ['worker.js', 'src/index.js', 'webmscore.mjs', 'webmscore.lib.wasm', 'webmscore.lib.mem.wasm', 'webmscore.lib.data',
    'renderer.js', 'verovio/verovio-module.mjs', 'verovio/verovio.mjs', 'fonts/roboto-latin-500-normal.woff2', 'fonts/roboto-latin-700-normal.woff2'];
const hex = async (bytes: Uint8Array) => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), byte => byte.toString(16).padStart(2, '0')).join('');

export type Harness = {
    session: ScoreSession;
    calls: EngineCall[];
    transformed: { part: Part; musicXmlPartIds: readonly string[] }[];
    laidOut: Part[];
};

/** Open a .mscx with two parts in a 'fitted', part-playback library over the fake engine. */
export async function openSession(): Promise<Harness> {
    const harness: Harness = { session: undefined as unknown as ScoreSession, calls: [], transformed: [], laidOut: [] };
    const files = new Map(ASSETS.map(path => [path, strToU8(path)]));
    const manifest = strToU8(JSON.stringify({ engine: 'webmscore-1.2.1', protocolVersion: 1,
        assets: await Promise.all(ASSETS.map(async path => ({ path, sha256: await hex(files.get(path)!) }))) }));
    (window as unknown as { fetch: (url: URL) => Promise<Response> }).fetch = url => {
        const path = String(url).slice(BASE.length);
        const body = path === 'manifest.json' ? manifest : files.get(path);
        return Promise.resolve(body ? new Response(body) : new Response(null, { status: 404 }));
    };
    class FakeWorker {
        onmessage: ((event: { data: unknown }) => void) | null = null;
        onerror: (() => void) | null = null;
        onmessageerror: (() => void) | null = null;
        postMessage({ id, method, params }: { id: number; method: string; params: unknown[] }) {
            harness.calls.push({ method, params });
            const result = answer(method, params);
            queueMicrotask(() => this.onmessage?.({ data: { id, result } }));
        }
        terminate() { this.onmessage = null; }
    }
    (window as unknown as { Worker: unknown }).Worker = FakeWorker;
    const library: ScoreLibrary = await createScoreLibrary({ adapter: 'webmscore-1.2.1', execution: 'worker', partPageStyle: 'fitted', partPlayback: true,
        assets: { manifestUrl: new URL('manifest.json', BASE), workerUrl: new URL('worker.js', BASE) } });
    harness.session = await library.open({ bytes: strToU8('<museScore version="4.20"><Score><Staff id="1"/></Score></museScore>'), format: 'mscx', name: 'marcha.mscx' }, {
        compatibility: 'allowUnverified',
        partTransform: ({ musicXml, part, musicXmlPartIds }) => {
            harness.transformed.push({ part, musicXmlPartIds });
            return { musicXml, warnings: [{ code: 'TRANSFORMED', message: part.name }] };
        },
        partLayout: part => { harness.laidOut.push(part); return { staffSpaceMm: 1.5 }; },
    });
    return harness;
}
