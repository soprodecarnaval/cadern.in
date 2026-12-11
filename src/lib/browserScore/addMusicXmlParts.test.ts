import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { chromium, type Browser, type Page } from 'playwright';
import { afterAll, afterEach, beforeAll, beforeEach, expect, test } from 'vitest';

// ScoreSession.addMusicXmlParts (056), over a fake engine (sessionHarness.ts). The session needs a
// real DOM (selectors, SVG checks), so the harness is bundled and run in Playwright's Chromium:
// `npx playwright install chromium` if it is missing.

declare const scoreHarness: typeof import('./sessionHarness');

const ORIGIN = 'https://score.test';
let browser: Browser;
let script: string;
let page: Page;

beforeAll(async () => {
    const bundled = await build({ entryPoints: [fileURLToPath(new URL('./sessionHarness.ts', import.meta.url))], bundle: true, write: false,
        format: 'iife', globalName: 'scoreHarness', platform: 'browser', target: 'es2022', logLevel: 'silent' });
    script = bundled.outputFiles[0].text;
    browser = await chromium.launch();
}, 60_000);
afterAll(async () => { await browser?.close(); });
beforeEach(async () => {
    page = await browser.newPage();
    // An https origin: the session needs a secure context (crypto.subtle, randomUUID).
    await page.route(`${ORIGIN}/**`, route => route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>session</title>' }));
    await page.goto(`${ORIGIN}/`);
    await page.addScriptTag({ content: script });
});
afterEach(async () => { await page.close(); });

const LOW_BRASS = [
    { musicXmlPartId: 'P3', name: ' Bombardino ', instruments: [{ id: 'euphonium', soundId: 'brass.euphonium', longName: 'Bombardino', shortName: 'Bomb.' }] },
    { musicXmlPartId: 'P4', name: 'Tuba em E♭' },
];

test('added parts join the catalog after the engine parts', async () => {
    const { before, catalog, listed } = await page.evaluate(async lowBrass => {
        const { session } = await scoreHarness.openSession();
        const before = await session.listParts();
        const catalog = await session.addMusicXmlParts!({ musicXml: scoreHarness.HOST_XML, parts: lowBrass });
        return { before, catalog, listed: await session.listParts() };
    }, LOW_BRASS);
    expect(catalog.revision).toBe(before.revision);
    expect(catalog.parts.slice(0, 2)).toEqual(before.parts);
    expect(before.parts.map(part => [part.name, part.ordinal, part.musicXmlPartId])).toEqual([['Trompete', 1, undefined], ['Tuba', 2, undefined]]);
    expect(catalog.parts.slice(2).map(({ name, ordinal, origin, musicXmlPartId, instrumentIds, instrumentNames, staffCount }) =>
        ({ name, ordinal, origin, musicXmlPartId, instrumentIds, instrumentNames, staffCount }))).toEqual([
        { name: 'Bombardino', ordinal: 3, origin: 'generated', musicXmlPartId: 'P3', instrumentIds: ['euphonium'], instrumentNames: ['Bombardino'], staffCount: 1 },
        { name: 'Tuba em E♭', ordinal: 4, origin: 'generated', musicXmlPartId: 'P4', instrumentIds: [], instrumentNames: [], staffCount: 1 },
    ]);
    expect(new Set(catalog.parts.map(part => part.id)).size).toBe(4);
    expect(listed.parts).toEqual(catalog.parts);
});

test('an added part is drawn from the host MusicXML through the part transform and layout', async () => {
    const result = await page.evaluate(async lowBrass => {
        const harness = await scoreHarness.openSession();
        const { session } = harness;
        const { parts } = await session.addMusicXmlParts!({ musicXml: scoreHarness.HOST_XML, parts: lowBrass });
        const view = { kind: 'part' as const, partId: parts[2].id };
        const pages = await session.getPages(view);
        const page = await session.renderPage(view, 1, { expectedRevision: 0 });
        const measured = await session.measureSheet(parts[2].id, {});
        return { bombardino: parts[2], pages, page, measured, transformed: harness.transformed, laidOut: harness.laidOut,
            engineCalls: harness.calls.map(call => call.method), measuredXml: harness.calls.find(call => call.method === 'measureSheet')!.params[0] as string };
    }, LOW_BRASS);
    expect(result.pages).toEqual({ revision: 0, pageCount: 1 });
    expect(result.page.svg).toContain('<desc>Bombardino</desc>');
    expect(result.page.filename).toBe('marcha--part-003-bombardino--page-0001.svg');
    expect(result.page.view).toEqual({ kind: 'part', partId: result.bombardino.id });
    const codes = result.page.warnings.map(warning => warning.code);
    expect(codes).toContain('TRANSFORMED');
    expect(codes).not.toContain('MUSICXML_FROM_FULL_SCORE');
    expect(result.transformed).toEqual([{ part: result.bombardino, musicXmlPartIds: ['P3'] }]);
    expect(result.laidOut).toContainEqual(result.bombardino);
    // An added part does not need the engine's full-score MusicXML.
    expect(result.engineCalls).not.toContain('musicxml');
    expect(result.measured.pageCount).toBe(1);
    expect(result.measuredXml).toContain('>Bombardino</part-name>');
    expect(result.measuredXml).not.toContain('>Tuba</part-name>');
});

test('an added part plays and exports the MIDI of its playback', async () => {
    const result = await page.evaluate(async lowBrass => {
        const harness = await scoreHarness.openSession();
        const { session } = harness;
        const { parts } = await session.addMusicXmlParts!({ musicXml: scoreHarness.HOST_XML, parts: lowBrass });
        const playback = await session.getPartPlayback(parts[3].id, { expectedRevision: 0 });
        const midi = await session.exportMidi({ kind: 'part', partId: parts[3].id }, { expectedRevision: 0 });
        const text = (bytes: Uint8Array) => new TextDecoder().decode(bytes);
        return { playback: playback && text(playback.midi), midi: text(midi.midi), filename: midi.filename, codes: midi.warnings.map(warning => warning.code),
            engineMidi: harness.calls.filter(call => call.method === 'midi').map(call => call.params) };
    }, LOW_BRASS);
    expect(result.playback).toBe('verovio-midi');
    expect(result.midi).toBe('verovio-midi');
    expect(result.filename).toBe('marcha--part-004-tuba-em-e.midi');
    expect(result.codes).toContain('MIDI_FROM_PART_MUSICXML');
    // The engine is not asked for the added part's MIDI (nor, without a play order, the score's).
    expect(result.engineMidi).toEqual([]);
});

test('engine parts, the score MIDI and exportMusicXml are unchanged', async () => {
    const run = (add: boolean) => page.evaluate(async ({ lowBrass, add }) => {
        const harness = await scoreHarness.openSession();
        const { session } = harness;
        if (add) {await session.addMusicXmlParts!({ musicXml: scoreHarness.HOST_XML, parts: lowBrass });}
        const { parts } = await session.listParts();
        const tuba = await session.renderPage({ kind: 'part', partId: parts[1].id }, 1, { expectedRevision: 0 });
        const scoreMidi = await session.exportMidi({ kind: 'score' }, { expectedRevision: 0 });
        const exported = await session.exportMusicXml({ expectedRevision: 0 });
        return { engineParts: parts.slice(0, 2).map(({ id: _id, ...part }) => part), tuba: { ...tuba, view: null },
            transformed: harness.transformed.map(({ part: { id: _id, ...part }, musicXmlPartIds }) => ({ part, musicXmlPartIds })),
            scoreMidi: { ...scoreMidi, midi: Array.from(scoreMidi.midi) },
            exported: { ...exported, parts: exported.parts.map(part => ({ ...part, catalogPart: part.catalogPart && part.catalogPart.name })) },
            engineMidi: scoreHarness.ENGINE_MIDI, mapped: exported.parts.map(part => part.catalogPart?.id === parts[exported.parts.indexOf(part)].id) };
    }, { lowBrass: LOW_BRASS, add });
    const without = await run(false);
    const withAdded = await run(true);
    expect(withAdded).toEqual(without);
    expect(withAdded.tuba.svg).toContain('<desc>Tuba</desc>');
    expect(withAdded.transformed).toEqual([{ part: withAdded.engineParts[1], musicXmlPartIds: ['P2'] }]);
    expect(withAdded.scoreMidi.midi).toEqual(withAdded.engineMidi);
    expect(withAdded.exported.musicXml).not.toContain('Bombardino');
    expect(withAdded.exported.partMapping).toBe('complete');
    expect(withAdded.mapped).toEqual([true, true]);
});

test('adding again keeps the ids of the same MusicXML parts and draws them again', async () => {
    const result = await page.evaluate(async lowBrass => {
        const { session } = await scoreHarness.openSession();
        const first = (await session.addMusicXmlParts!({ musicXml: scoreHarness.HOST_XML, parts: lowBrass })).parts;
        const before = await session.renderPage({ kind: 'part', partId: first[2].id }, 1, { expectedRevision: 0 });
        const renamed = scoreHarness.HOST_XML.replace('<part-name>Bombardino</part-name>', '<part-name>Bombardino novo</part-name>');
        const second = (await session.addMusicXmlParts!({ musicXml: renamed, parts: [lowBrass[1], lowBrass[0]] })).parts;
        const after = await session.renderPage({ kind: 'part', partId: first[2].id }, 1, { expectedRevision: 0 });
        const third = (await session.addMusicXmlParts!({ musicXml: scoreHarness.HOST_XML, parts: [lowBrass[0]] })).parts;
        const dropped = await session.getPages({ kind: 'part', partId: first[3].id }).then(() => 'drawn', (error: { code: string }) => error.code);
        return { first, second, third, before: before.svg, after: after.svg, dropped };
    }, LOW_BRASS);
    const { first, second, third } = result;
    expect(second.slice(0, 2)).toEqual(first.slice(0, 2));
    expect(second.slice(2).map(part => [part.musicXmlPartId, part.id, part.ordinal])).toEqual([['P4', first[3].id, 3], ['P3', first[2].id, 4]]);
    expect(result.before).toContain('<desc>Bombardino</desc>');
    expect(result.after).toContain('<desc>Bombardino novo</desc>');
    expect(third.map(part => part.id)).toEqual([first[0].id, first[1].id, first[2].id]);
    expect(result.dropped).toBe('PART_NOT_FOUND');
});

test('adding no parts clears them and their drawn pages', async () => {
    const result = await page.evaluate(async lowBrass => {
        const harness = await scoreHarness.openSession();
        const { session } = harness;
        const before = await session.listParts();
        const { parts } = await session.addMusicXmlParts!({ musicXml: scoreHarness.HOST_XML, parts: lowBrass });
        await session.renderPage({ kind: 'part', partId: parts[2].id }, 1, { expectedRevision: 0 });
        const cleared = await session.addMusicXmlParts!({ musicXml: scoreHarness.HOST_XML, parts: [] });
        const gone = await session.renderPage({ kind: 'part', partId: parts[2].id }, 1, { expectedRevision: 0 }).then(() => 'drawn', (error: { code: string }) => error.code);
        const again = (await session.addMusicXmlParts!({ musicXml: scoreHarness.HOST_XML, parts: [lowBrass[0]] })).parts;
        const renders = harness.calls.filter(call => call.method === 'renderSheet').length;
        await session.renderPage({ kind: 'part', partId: again[2].id }, 1, { expectedRevision: 0 });
        return { before: before.parts, parts, cleared: cleared.parts, gone, again, rendered: harness.calls.filter(call => call.method === 'renderSheet').length - renders };
    }, LOW_BRASS);
    expect(result.cleared).toEqual(result.before);
    expect(result.gone).toBe('PART_NOT_FOUND');
    // Added again after clearing, the part is new and drawn again.
    expect(result.again[2].id).not.toBe(result.parts[2].id);
    expect(result.rendered).toBe(1);
});

test('bad input fails with INVALID_INPUT and keeps the added parts', async () => {
    const result = await page.evaluate(async lowBrass => {
        const { session } = await scoreHarness.openSession();
        const { parts } = await session.addMusicXmlParts!({ musicXml: scoreHarness.HOST_XML, parts: lowBrass });
        const xml = scoreHarness.HOST_XML;
        const bad: unknown[] = [
            null,
            { musicXml: xml },
            { musicXml: 42, parts: [] },
            { musicXml: '<not-xml', parts: lowBrass },
            { musicXml: '<score-timewise/>', parts: lowBrass },
            { musicXml: xml, parts: [{ musicXmlPartId: 'P9', name: 'Nada' }] },
            { musicXml: xml, parts: [lowBrass[0], lowBrass[0]] },
            { musicXml: xml, parts: [{ musicXmlPartId: 'P3', name: '  ' }] },
            { musicXml: xml, parts: [{ musicXmlPartId: 'P3' }] },
            { musicXml: xml, parts: [{ musicXmlPartId: 'P3', name: 'Bombardino', instruments: 'euphonium' }] },
            { musicXml: xml, parts: [null] },
        ];
        const codes: string[] = [];
        for (const input of bad) {
            codes.push(await session.addMusicXmlParts!(input as Parameters<NonNullable<typeof session.addMusicXmlParts>>[0])
                .then(() => 'added', (error: { name: string; code: string }) => `${error.name}:${error.code}`));
        }
        return { codes, parts, after: (await session.listParts()).parts };
    }, LOW_BRASS);
    expect(result.codes).toEqual(result.codes.map(() => 'ScoreError:INVALID_INPUT'));
    expect(result.after).toEqual(result.parts);
});

test('the arrangement draws the added parts after the part they follow, with their labels', async () => {
    const drawn = await page.evaluate(async lowBrass => {
        const { session } = await scoreHarness.openSession();
        const names = async (options: { addedParts?: readonly string[] } = {}) => {
            const { revision } = await session.listParts();
            const { pages } = await session.renderArrangement({ expectedRevision: revision, labels: { 3: 'Bombardino', 4: 'Tuba Eb' }, ...options });
            return new DOMParser().parseFromString(pages[0], 'image/svg+xml').querySelector('desc')?.textContent;
        };
        const before = await names();
        const catalog = await session.addMusicXmlParts!({ musicXml: scoreHarness.HOST_XML, parts: lowBrass });
        const all = await names();
        const one = await names({ addedParts: [catalog.parts[3].id] });
        await session.addMusicXmlParts!({ musicXml: scoreHarness.HOST_XML, parts: [] });
        return { before, all, one, cleared: await names() };
    }, LOW_BRASS);
    expect(drawn).toEqual({ before: 'Trompete,Tuba', all: 'Trompete,Tuba,Bombardino,Tuba Eb', one: 'Trompete,Tuba,Tuba Eb', cleared: 'Trompete,Tuba' });
});
