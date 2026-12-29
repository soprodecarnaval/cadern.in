// End-to-end test of the browser upload (ticket 018), against the Firebase
// emulators (demo-cadernin). Run with `npm run test:e2e`, which starts the
// emulators; it seeds them, starts a dev server with the browser upload as
// the default, and drives it in headless Chromium:
//   1. sign in as an editor, send test-scores/all-instruments.mscz, change a
//      formatting control, upload; check the revision, the Storage files and
//      the reader;
//   2. a stale songbook link is refused and writes nothing;
//   3. reformat that revision, then build a songbook PDF from its pages;
//   4. send test-scores/marcha-do-remador.mscz (its voltas get moved; fingerings never
//      do) and verify that smart-formatting moves make it into Storage and a songbook PDF;
//   5. send that file again as a new version: Dados starts from the saved data (task 042).
// Env: CHROME (a Chrome/Chromium binary; default: Playwright's Chromium),
// E2E_PORT (default 5199). Fails when an engine asset is missing (the engine
// cannot load) or when the staleness gate lets a stale link through.
import { spawn } from 'node:child_process';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const PROJECT = 'demo-cadernin';
const PORT = Number(process.env.E2E_PORT ?? 5199);
const BASE = `http://127.0.0.1:${PORT}`;
const FIRESTORE = `http://${process.env.FIRESTORE_EMULATOR_HOST ?? '127.0.0.1:8080'}/v1/projects/${PROJECT}/databases/(default)/documents/`;
const AUTH = `http://${process.env.FIREBASE_AUTH_EMULATOR_HOST ?? '127.0.0.1:9099'}/identitytoolkit.googleapis.com/v1/projects/${PROJECT}`;
const ADMIN = { Authorization: 'Bearer owner' };
// The ordinal of each part selected in Formatação, by name.
const partOrdinals = new Map();
const sizedParts = [[/^Trompete/, "1.25"], [/^Tuba/, "0.65"]];
const SCORE = resolve('test-scores/all-instruments.mscz');
// A real arrangement whose voltas smart formatting moves (fingerings never move, 044).
const VOLTA_SCORE = resolve('test-scores/marcha-do-remador.mscz');

const run = (command, args, env = {}) => new Promise((done, fail) => {
    const child = spawn(command, args, { stdio: 'inherit', env: { ...process.env, ...env } });
    child.on('exit', code => (code === 0 ? done() : fail(new Error(`${command} ${args.join(' ')} exited with ${code}`))));
});
const json = async (url, init) => {
    const response = await fetch(url, init);
    if (!response.ok) throw new Error(`${url}: ${response.status} ${await response.text()}`);
    return response.json();
};
const doc = path => json(FIRESTORE + path, { headers: ADMIN }).then(d => d.fields ?? {});
const docs = path => json(FIRESTORE + path, { headers: ADMIN }).then(d => d.documents ?? []);
const str = field => field?.stringValue;

// Seed, and mark the seeded accounts' e-mail as verified (the app asks for it).
await run('npx', ['tsx', 'scripts/dev/seedEmulators.ts']);
const { users = [] } = await json(`${AUTH}/accounts:batchGet?maxResults=100`, { headers: ADMIN });
for (const user of users) {
    await json(`${AUTH}/accounts:update`, { method: 'POST', headers: { ...ADMIN, 'Content-Type': 'application/json' },
        body: JSON.stringify({ localId: user.localId, emailVerified: true }) });
}

const server = spawn(resolve('node_modules/.bin/vite'), ['--port', String(PORT), '--strictPort', '--host', '127.0.0.1'], {
    stdio: ['ignore', 'ignore', 'inherit'],
    env: { ...process.env, VITE_USE_EMULATORS: 'true', VITE_FEATURE_FLAG_COLLAB_FLOW: 'true', VITE_FEATURE_FLAG_BROWSER_UPLOAD: 'default', VITE_FEATURE_FLAG_SMART_FORMATTING: 'true' },
});
let serverExit = null;
server.on('exit', code => { serverExit = code; });
for (let i = 0; i < 60 && serverExit === null; i++) {
    if (await fetch(BASE).then(r => r.ok, () => false)) break;
    await new Promise(done => setTimeout(done, 1000));
}
if (serverExit !== null) throw new Error(`The dev server exited (${serverExit}); is port ${PORT} free?`);

const browser = await chromium.launch({ headless: true, ...(process.env.CHROME ? { executablePath: process.env.CHROME } : {}) });
const failures = [];
const step = async (name, body) => {
    try { await body(); console.log(`ok - ${name}`); } catch (error) { failures.push(name); console.log(`not ok - ${name}\n  ${String(error.stack ?? error).split('\n').slice(0, 4).join('\n  ')}`); }
};

async function signedInPage(path) {
    const page = await browser.newPage({ viewport: { width: 1400, height: 1000 } });
    page.on('pageerror', error => console.log('  page error:', error.message));
    await page.goto(BASE + path);
    await page.getByRole('button', { name: 'Entrar' }).first().click();
    await page.locator('input[type=email]:visible').first().fill('editor@dev.cadern.in');
    await page.locator('input[type=password]:visible').first().fill('senha123');
    await page.locator('input[type=password]:visible').first().press('Enter');
    await page.getByText('Entre na sua conta para enviar').waitFor({ state: 'detached', timeout: 20000 }).catch(() => undefined);
    await page.locator('.modal').waitFor({ state: 'detached', timeout: 20000 }).catch(() => undefined);
    return page;
}

async function correctFingering(page) {
    await page.getByRole('tab', { name: /^Trompete/ }).first().click();
    const partLabel = (await page.locator('#enviar-parte').innerText()).replace(/^Parte: /, '');
    const partName = await page.locator('.enviar-preview').getAttribute('data-part-name');
    await page.locator('.enviar-preview midi-player[src^="blob:"]').waitFor();
    const fingering = page.frameLocator('.enviar-collision-page').locator('g.fing[id]').first();
    const id = await fingering.getAttribute('id');
    const original = await fingering.getAttribute('transform');
    const positioning = page.getByRole('group', { name: 'Posicionamento' });
    const undo = positioning.getByRole('button', { name: 'Desfazer último movimento' });
    assert.equal(await undo.isEnabled(), false, 'undo is disabled before a manual edit');
    assert.equal(await positioning.getByRole('button', { name: 'Restaurar posições' }).isEnabled(), false);
    const waitForOriginal = () => page.waitForFunction(({ id, original }) => {
        const marking = document.querySelector('.enviar-collision-page')?.contentDocument?.getElementById(id);
        return marking && marking.getAttribute('transform') === original;
    }, { id, original });
    const drag = async () => {
        const text = fingering.locator('text');
        await text.scrollIntoViewIfNeeded();
        const box = await text.boundingBox();
        assert(box, 'the fingering has rendered text');
        const x = box.x + box.width / 2;
        const y = box.y + box.height / 2;
        await page.mouse.move(x, y);
        await page.mouse.down();
        await page.mouse.move(x + 9, y - 6, { steps: 4 });
        await page.mouse.up();
        await undo.click({ trial: true });
        const transform = await fingering.getAttribute('transform');
        assert.match(transform, /^translate\([\d.]+ -[\d.]+\)/);
        return transform;
    };

    await drag();
    await undo.click();
    await waitForOriginal();
    await page.setViewportSize({ width: 1050, height: 1000 });
    await drag();
    await positioning.getByRole('button', { name: 'Restaurar posições' }).click();
    await waitForOriginal();
    await page.setViewportSize({ width: 1400, height: 1000 });
    const transform = await drag();
    const preview = page.locator('.enviar-preview iframe');
    const corrected = await preview.getAttribute('srcdoc');
    await page.getByRole('tab', { name: /^Tuba/ }).first().click();
    await page.getByRole('tab', { name: /^Trompete/ }).first().click();
    assert.equal(await preview.getAttribute('srcdoc'), corrected, 'switching parts preserves the correction');
    return { partName, partLabel, id, transform, corrected };
}

async function sendThroughScreen(page, { file, tweak = false, metadata = null } = {}) {
    if (file) {
        await page.locator('input[type=file]').setInputFiles(file);
        await page.getByRole('heading', { name: 'Partes', exact: true }).waitFor({ timeout: 180000 });
        await page.getByRole('button', { name: 'Continuar' }).click();
        await page.getByRole('heading', { name: 'Dados', exact: true }).waitFor();
        assert((await page.getByLabel('Título').inputValue()).trim(), 'title read from the file');
        if (metadata?.composer !== undefined) {
            await page.getByLabel('Compositor').fill(metadata.composer);
            await page.getByLabel('Tags').fill(metadata.tags);
        }
        await page.getByRole('button', { name: /^Formatar/ }).click();
        await page.getByRole('heading', { name: 'Formatação', exact: true }).waitFor();
    } else {
        // A reformat keeps the stored parts and data: it opens on the formatting.
        await page.getByRole('heading', { name: 'Formatação', exact: true }).waitFor({ timeout: 180000 });
        assert.deepEqual(await page.getByRole('list', { name: 'Etapas do envio' }).getByRole('listitem').allInnerTexts(),
            ['1 Formatação', '2 Enviar']);
    }
    const undoAuto = page.getByRole('button', { name: 'Desfazer ajuste automático' });
    if (file) {
        await undoAuto.waitFor({ timeout: 300000 });
        if (tweak) await page.getByText(/^19 partes ajustadas/).waitFor();
        assert.equal(await page.getByRole('dialog', { name: /Ajuste automático/ }).count(), 0);
        await undoAuto.click();
    } else {
        assert.equal(await page.getByRole('button', { name: 'Cancelar' }).count(), 0, 'reformat does not start an automatic run');
        assert.equal(await undoAuto.count(), 0, 'reformat has no automatic adjustment to undo');
    }
    await page.waitForFunction(() => document.querySelectorAll('.enviar-preview iframe').length > 0 && !document.querySelector('.enviar-preview[aria-busy=true]'), null, { timeout: 300000 });
    let correction;
    if (tweak) {
        const sizeControls = page.getByRole('group', { name: 'Tamanho dos números' });
        const sizeInput = sizeControls.getByRole('spinbutton');
        const preview = page.locator('.enviar-preview iframe');
        const selectPart = async (name) => {
            await page.getByRole('tab', { name }).first().click();
            await preview.waitFor();
            await page.locator('.enviar-preview[aria-busy=false]').waitFor();
            const article = page.locator('.enviar-preview');
            partOrdinals.set(await article.getAttribute('data-part-name'), await article.getAttribute('data-part-ordinal'));
            return article.getAttribute('data-part-name');
        };
        const original = new Map();
        for (const [name] of sizedParts) {
            original.set(await selectPart(name), await preview.getAttribute('srcdoc'));
        }
        for (const [part, size] of sizedParts) {
            const name = await selectPart(part);
            assert.equal(await preview.getAttribute('srcdoc'), original.get(name), 'other parts keep their preview');
            assert(await sizeControls.getByRole('radio', { name: 'Automático' }).isChecked());
            await sizeControls.getByRole('radio', { name: 'Fixo' }).check();
            await sizeInput.fill(size);
            await page.waitForFunction(({ previous }) => {
                const frame = document.querySelector('.enviar-preview[aria-busy=false] iframe');
                return frame && frame.getAttribute('srcdoc') !== previous;
            }, { previous: original.get(name) });
        }
        for (const [name, size] of sizedParts) {
            await selectPart(name);
            assert.equal(Number((await sizeInput.inputValue()).replace(',', '.')), Number(size));
        }
        // Staff size of one part: the stepper starts from the size the fit chose and goes up 0.05 mm.
        const staff = page.getByRole('group', { name: 'Tamanho da pauta' });
        const staffInput = staff.getByRole('spinbutton');
        const automatic = Number((await staffInput.inputValue()).replace(',', '.'));
        assert(automatic >= 0.8 && automatic <= 2.4, `automatic staff size shown (${automatic})`);
        const before = await preview.getAttribute('srcdoc');
        await page.getByRole('button', { name: 'Diminuir: Tamanho da pauta' }).click();
        await page.waitForFunction(({ previous }) => {
            const frame = document.querySelector('.enviar-preview[aria-busy=false] iframe');
            return frame && frame.getAttribute('srcdoc') !== previous;
        }, { previous: before }, { timeout: 120000 });
        assert(await staff.getByRole('radio', { name: 'Fixo' }).isChecked());
        assert.equal(Number((await staffInput.inputValue()).replace(',', '.')), Number((automatic - 0.05).toFixed(2)));
        correction = await correctFingering(page);
    }
    await page.getByRole('button', { name: 'Continuar' }).click();
    await page.waitForFunction(() => document.querySelector('.enviar-summary') || document.querySelector('[role=alert]'), null, { timeout: 60000 });
    if (correction) {
        await page.getByRole('button', { name: 'Voltar à formatação' }).click();
        assert.equal(await page.locator('.enviar-preview iframe').getAttribute('srcdoc'), correction.corrected, 'returning from send preserves the correction');
        await page.getByRole('button', { name: 'Continuar' }).click();
        await page.locator('.enviar-summary').waitFor();
    }
    return correction;
}

let revisionId = null;
let sentScoreId = null;
let retitledScoreId = null;
let correctedPart = null;
let savedCorrection = null;
try {
    await step('sends all-instruments.mscz from the browser', async () => {
        const page = await signedInPage('/acervo-dev/enviar');
        const correction = await sendThroughScreen(page, { file: SCORE, tweak: true, metadata: { composer: 'Compositora E2E', tags: 'marcha, frevo' } });
        savedCorrection = correction;
        assert.equal(await page.locator('[role=alert]').count(), 0, 'no error');
        assert.match(await page.locator('.enviar-summary').innerText(), /Partitura nova/);
        const sendStarted = Date.now();
        await page.getByRole('button', { name: 'Enviar partitura' }).click();
        await page.waitForFunction(() => /Enviando arquivos|Salvando/.test(document.querySelector('[role=status]')?.textContent ?? '') || document.querySelector('#enviar-feito'), null, { timeout: 300000 });
        const prepared = Date.now() - sendStarted;
        await page.locator('#enviar-feito').waitFor({ timeout: 300000 });
        console.log(`  sent 19 parts in ${Date.now() - sendStarted} ms, of which ${prepared} ms preparing pages and MIDI`);
        const href = await page.getByRole('link', { name: 'Ver a partitura' }).getAttribute('href');
        const [, scoreId, revision] = /\/partituras\/([^/]+)\/versoes\/([^/?]+)/.exec(href);
        assert.match(scoreId, /^acervo-dev-/);
        sentScoreId = scoreId;
        revisionId = revision;
        // Firestore: the revision and its parts, the score pointing at it.
        const score = await doc(`scores/${scoreId}`);
        assert.equal(str(score.latestRevisionId), revision);
        const data = await doc(`scores/${scoreId}/scoreRevisions/${revision}`);
        const parts = data.parts.arrayValue.values.map(v => v.mapValue.fields);
        assert.equal(parts.length, 19);
        // Dados: the corrections are the stored metadata.
        const stored = data.metadata.mapValue.fields;
        assert.equal(str(stored.composer), 'Compositora E2E');
        assert.deepEqual(stored.tags.arrayValue.values.map(str), ['marcha', 'frevo']);
        assert(parts.some(p => str(p.instrument) === 'trompete pirata'), 'fingered trumpets are piratas');
        // Storage: every file the revision lists exists, under the exporter's keys.
        const files = [data.mscz, data.metajson, data.midi, ...parts.flatMap(p => [p.midi, ...p.svg.arrayValue.values])].map(v => v.mapValue.fields);
        for (const file of files) {
            assert.match(str(file.path), new RegExp(`^projects/acervo-dev/scores/${scoreId}/${revision}/(score\\.(mscz|metajson|midi)|parts/.+-\\d+\\.svg|parts/.+\\.midi)$`));
            const response = await fetch(str(file.url));
            assert(response.ok, `${str(file.path)} is readable`);
        }
        const metajson = await (await fetch(str(data.metajson.mapValue.fields.url))).json();
        assert.equal(metajson.version, 2);
        assert.equal(metajson.formatting?.fingering?.size, undefined);
        for (const [pattern, size] of sizedParts) {
            const name = parts.map(part => str(part.name)).find(name => pattern.test(name));
            assert(name, `saved part for ${pattern}`);
            // Part settings are keyed by ordinal (023), so parts with the same name keep their own.
            const ordinal = partOrdinals.get(name);
            assert(ordinal, `ordinal of ${name}`);
            assert.equal(metajson.formatting.parts[`#${ordinal}`].fingering.size, Number(size));
        }
        assert.match(metajson.renderer?.manifestSha256 ?? '', /^[0-9a-f]{64}$/);
        const svg = await (await fetch(str(parts[0].svg.arrayValue.values[0].mapValue.fields.url))).text();
        assert(!svg.includes('@font-face {\n    font-family: "Liberation"'), 'stored pages do not embed the shared fonts');
        correctedPart = parts.find(part => str(part.name) === correction.partName);
        assert(correctedPart, 'the corrected part was uploaded');
        const correctedSvg = await (await fetch(str(correctedPart.svg.arrayValue.values[0].mapValue.fields.url))).text();
        const storedTransform = await page.evaluate(({ correctedSvg, id }) => {
            const doc = new DOMParser().parseFromString(correctedSvg, 'image/svg+xml');
            return doc.getElementById(id)?.getAttribute('transform');
        }, { correctedSvg, id: correction.id });
        assert.equal(storedTransform, correction.transform, 'Storage contains the exact preview correction');
        assert(!correctedSvg.includes('data-dragging'), 'editor state stays out of Storage');
        const playback = correctedPart.playback?.mapValue.fields;
        assert(playback, 'the corrected part has playback assets');
        const listeningUrl = str(playback.midi.mapValue.fields.url);
        const timingResponse = await fetch(str(playback.timing.mapValue.fields.url));
        assert(timingResponse.ok, 'the timing sidecar is readable');
        const { version, frames } = await timingResponse.json();
        assert.equal(version, 1);
        const listeningMidi = Buffer.from(await (await fetch(listeningUrl)).arrayBuffer());
        assert.equal(listeningMidi.subarray(0, 4).toString(), 'MThd');
        const noteId = await page.evaluate(({ correctedSvg, frames }) => {
            const doc = new DOMParser().parseFromString(correctedSvg, 'image/svg+xml');
            return frames.flatMap(frame => frame.notes).find(id => doc.getElementById(id)?.classList.contains('note'));
        }, { correctedSvg, frames });
        assert(noteId, 'the timing map refers to notes on the saved, corrected SVG');
        // The reader loads the saved pages and matched playback without entering reformat.
        await page.goto(BASE + href);
        await page.getByRole('tab', { name: correction.partLabel, exact: true }).click();
        await page.waitForFunction(url => [...document.querySelectorAll('midi-player')].some(
            player => player.getAttribute('src') === url,
        ), listeningUrl, { timeout: 60000 });
        const readerPage = page.frameLocator('iframe[title$="Página 1"]');
        await readerPage.locator(`[id="${noteId}"]`).waitFor();
        await page.waitForFunction(() => [...document.images].some(img => img.src.startsWith('blob:') && img.naturalWidth > 0), null, { timeout: 60000 });
        const arrangement = data.arrangement?.mapValue.fields;
        assert(arrangement, 'the full arrangement is stored with the revision');
        const arrangementPages = arrangement.svg.arrayValue.values;
        assert.equal(arrangementPages.length, 1, 'the full score fits on one A4 page');
        const fullSvg = await (await fetch(str(arrangementPages[0].mapValue.fields.url))).text();
        assert(!/class="fing"/.test(fullSvg), 'the full score omits fingering on all staves');
        const panel = page.getByRole('dialog', { name: 'Arranjo completo' });
        assert.equal(await panel.count(), 0, 'the arrangement dialog starts closed');
        await page.getByRole('button', { name: 'Arranjo completo' }).click();
        await panel.waitFor();
        const arrangementMidiUrl = str(arrangement.playback.mapValue.fields.midi.mapValue.fields.url);
        await panel.locator('midi-player').waitFor();
        assert.equal(await panel.locator('midi-player').getAttribute('src'), arrangementMidiUrl);
        const arrangementPdf = page.waitForEvent('download', { timeout: 120000 });
        await panel.getByRole('button', { name: 'Imprimir arranjo' }).click();
        const pdf = await (await arrangementPdf).createReadStream();
        const buffers = [];
        for await (const chunk of pdf) buffers.push(chunk);
        const print = Buffer.concat(buffers).toString('latin1');
        assert(print.startsWith('%PDF'));
        const paper = [...print.matchAll(/\/MediaBox \[0 0 ([\d.]+) ([\d.]+)\]/g)];
        assert.equal(paper.length, arrangementPages.length, 'the PDF contains only the arrangement pages');
        for (const [, width, height] of paper) {
            assert(Math.abs(Number(width) - 841.89) < 0.1 && Math.abs(Number(height) - 595.28) < 0.1);
        }
        await page.close();
    });

    await step('refuses a stale songbook link and writes nothing', async () => {
        const songbook = await doc('songbooks/acervo-dev~carnaval-dev');
        const before = str(songbook.currentRevisionId);
        const scoresBefore = (await docs('scores/acervo-dev-mamae-eu-quero/scoreRevisions')).length;
        const page = await signedInPage(`/acervo-dev/enviar?partitura=acervo-dev-mamae-eu-quero&caderninho=acervo-dev~carnaval-dev&versaoCaderninho=stale-${before}`);
        await sendThroughScreen(page, { file: SCORE });
        assert.match(await page.locator('[role=alert]').innerText(), /O caderninho mudou/);
        assert.equal(await page.getByRole('button', { name: 'Enviar partitura' }).isEnabled(), false, 'cannot send');
        assert.equal(str((await doc('songbooks/acervo-dev~carnaval-dev')).currentRevisionId), before);
        assert.equal((await docs('scores/acervo-dev-mamae-eu-quero/scoreRevisions')).length, scoresBefore);
        await page.close();
    });

    await step('reformats the revision and builds a songbook PDF from the corrected pages', async () => {
        assert(revisionId, 'needs the first case');
        const scoreId = sentScoreId;
        const page = await signedInPage(`/acervo-dev/enviar?partitura=${scoreId}&versao=${revisionId}&base=${revisionId}&modo=reformatar`);
        const base = await doc(`scores/${scoreId}/scoreRevisions/${revisionId}`);
        await sendThroughScreen(page);
        assert.match(await page.locator('.enviar-summary').innerText(), /Nova versão/);
        await page.getByRole('button', { name: 'Enviar partitura' }).click();
        await page.locator('#enviar-feito').waitFor({ timeout: 300000 });
        const latest = str((await doc(`scores/${scoreId}`)).latestRevisionId);
        const data = await doc(`scores/${scoreId}/scoreRevisions/${latest}`);
        assert.equal(str(data.kind), 'reformat');
        assert.equal(str(data.prevRevisionId), revisionId);
        // Started from the base revision's MusicXML: the same parts, and the score's saved data.
        const names = (revision) => revision.parts.arrayValue.values.map(v => str(v.mapValue.fields.name)).sort();
        assert.deepEqual(names(data), names(base));
        assert.equal(str(data.metadata.mapValue.fields.composer), 'Compositora E2E');
        const musicXml = await (await fetch(str(data.musicxml.mapValue.fields.url))).text();
        assert.match(musicXml, /<miscellaneous-field name="cadernin-part">/, 'the new MusicXML carries the part map');
        const reformatted = data.parts.arrayValue.values.map(v => v.mapValue.fields)
            .find(part => str(part.name) === savedCorrection.partName);
        const latestSvg = await (await fetch(str(reformatted.svg.arrayValue.values[0].mapValue.fields.url))).text();
        const transform = await page.evaluate(({ markup, id }) => {
            const doc = new DOMParser().parseFromString(markup, 'image/svg+xml');
            return doc.getElementById(id)?.getAttribute('transform');
        }, { markup: latestSvg, id: savedCorrection.id });
        assert.equal(transform, savedCorrection.transform, 'reformat preserves the manual offset on the new revision');
        // The songbook can still print the corrected revision with its shared fonts.
        assert(correctedPart, 'needs the corrected part from the first case');
        const svg = correctedPart.svg.arrayValue.values.map(v => str(v.mapValue.fields.url));
        const download = page.waitForEvent('download', { timeout: 120000 });
        await page.evaluate(async ({ svg }) => {
            const { createSongBook } = await import('/src/createSongBook.ts');
            await createSongBook({ title: 'E2E', instrument: 'trompete pirata', coverImageUrl: '', backSheetPageNumber: false, carnivalMode: false, antiAssedioPages: false,
                sections: [{ title: 'Seção', scores: [{ score: { id: 's', title: 'All instruments', composer: '', sub: '', tags: [] },
                    revision: { parts: [{ name: 'Trompete', instrument: 'trompete pirata', svg, midi: '' }] }, index: 1 }] }] });
        }, { svg });
        const pdf = await (await download).createReadStream();
        const chunks = [];
        for await (const chunk of pdf) chunks.push(chunk);
        const text = Buffer.concat(chunks).toString('latin1');
        assert(text.startsWith('%PDF'), 'a PDF');
        assert(/LiberationSerif/.test(text), 'the shared text fonts are embedded');
        await page.close();
    });
    await step('stores smart-formatting moves and prints the adjusted page', async () => {
        const page = await signedInPage('/acervo-dev/enviar');
        await page.locator('input[type=file]').setInputFiles(VOLTA_SCORE);
        await page.getByRole('heading', { name: 'Partes', exact: true }).waitFor({ timeout: 180000 });
        const trumpet = page.getByRole('checkbox', { name: /^Enviar PETE/ }).first();
        const trumpetName = await trumpet.getAttribute('aria-label');
        assert(trumpetName, 'the fixture has a trumpet part (PETE)');
        for (const part of await page.getByRole('checkbox', { name: /^Enviar/ }).all()) {
            if (await part.getAttribute('aria-label') !== trumpetName) await part.uncheck();
        }
        await page.getByRole('button', { name: 'Continuar' }).click();
        await page.getByLabel('Título').fill('Ajuste automático E2E');
        await page.getByRole('button', { name: /^Formatar/ }).click();
        await page.getByText(/^1 parte ajustada/).waitFor({ timeout: 120000 });
        await page.getByRole('radio', { name: 'Pistos' }).check();
        const preview = page.locator('.enviar-preview iframe');
        await page.frameLocator('.enviar-preview iframe').locator('g.fing').first().waitFor();
        await page.getByRole('button', { name: 'Fechar aviso' }).click();
        await page.getByRole('button', { name: /Ajuste automático/ }).click();
        await page.getByRole('button', { name: 'Desfazer ajuste automático' }).waitFor({ timeout: 120000 });
        await preview.waitFor();
        const previewMarkup = await preview.getAttribute('srcdoc');

        await page.getByRole('button', { name: 'Continuar' }).click();
        await page.getByRole('button', { name: 'Enviar partitura' }).click();
        await page.locator('#enviar-feito').waitFor({ timeout: 300000 });
        const href = await page.getByRole('link', { name: 'Ver a partitura' }).getAttribute('href');
        const [, scoreId, revision] = /\/partituras\/([^/]+)\/versoes\/([^/?]+)/.exec(href);
        retitledScoreId = scoreId;
        const data = await doc(`scores/${scoreId}/scoreRevisions/${revision}`);
        const [part] = data.parts.arrayValue.values.map((value) => value.mapValue.fields);
        const svg = part.svg.arrayValue.values.map((value) => str(value.mapValue.fields.url));
        const storedSvg = await (await fetch(svg[0])).text();
        const manifest = await (await fetch(str(data.metajson.mapValue.fields.url))).json();
        const [ordinal] = manifest.formatting.smartFormatting.parts;
        const offsets = manifest.formatting.manualOffsets[ordinal];
        assert(offsets.length > 0, 'the automatic moves were saved with the revision');
        const transforms = await page.evaluate(({ previewMarkup, storedSvg, offsets }) => {
            const preview = new DOMParser().parseFromString(previewMarkup, 'text/html');
            const stored = new DOMParser().parseFromString(storedSvg, 'image/svg+xml');
            const transform = (doc, { id, voltaIndex }) => (id
                ? doc.getElementById(id) : doc.querySelectorAll('g.ending > g.voltaBracket')[voltaIndex])
                ?.getAttribute('transform') ?? null;
            return offsets.map(({ target, x, y }) => ({
                expected: transform(preview, target), actual: transform(stored, target), prefix: `translate(${x} ${y})`,
            }));
        }, { previewMarkup, storedSvg, offsets });
        for (const { actual, expected, prefix } of transforms) {
            assert(actual?.startsWith(prefix), 'each recorded offset is applied in the saved SVG');
            assert.equal(actual, expected, 'Storage contains the exact automatic preview moves');
        }

        const download = page.waitForEvent('download', { timeout: 120000 });
        await page.evaluate(async ({ svg }) => {
            const { createSongBook } = await import('/src/createSongBook.ts');
            await createSongBook({ title: 'Ajuste E2E', instrument: 'trompete pirata', coverImageUrl: '', backSheetPageNumber: false,
                carnivalMode: false, antiAssedioPages: false,
                sections: [{ title: 'Seção', scores: [{ score: { id: 's', title: 'Ajuste automático E2E', composer: '', sub: '', tags: [] },
                    revision: { parts: [{ name: 'Trompete', instrument: 'trompete pirata', svg, midi: '' }] }, index: 1 }] }] });
        }, { svg });
        const pdf = await (await download).createReadStream();
        const chunks = [];
        for await (const chunk of pdf) chunks.push(chunk);
        assert(Buffer.concat(chunks).subarray(0, 4).equals(Buffer.from('%PDF')), 'the adjusted revision prints to PDF');
        await page.close();
    });
    await step('starts a new version from the saved data, not the file\'s', async () => {
        assert(retitledScoreId, 'a score to update');
        // An admin's correction; the file has no identity and another title.
        await json(`${FIRESTORE}scores/${retitledScoreId}?updateMask.fieldPaths=metadataOverride`, {
            method: 'PATCH', headers: { ...ADMIN, 'Content-Type': 'application/json' },
            body: JSON.stringify({ fields: { metadataOverride: { mapValue: { fields: { composer: { stringValue: 'Corrigida E2E' } } } } } }),
        });
        const before = str((await doc(`scores/${retitledScoreId}`)).latestRevisionId);
        const page = await signedInPage(`/acervo-dev/enviar?partitura=${retitledScoreId}&versao=${before}`);
        await page.locator('input[type=file]').setInputFiles(VOLTA_SCORE);
        await page.getByRole('heading', { name: 'Partes', exact: true }).waitFor({ timeout: 180000 });
        const trumpetName = await page.getByRole('checkbox', { name: /^Enviar PETE/ }).first().getAttribute('aria-label');
        for (const part of await page.getByRole('checkbox', { name: /^Enviar/ }).all()) {
            if (await part.getAttribute('aria-label') !== trumpetName) await part.uncheck();
        }
        await page.getByRole('button', { name: 'Continuar' }).click();
        assert.equal(await page.getByLabel('Título').inputValue(), 'Ajuste automático E2E');
        const composer = page.getByLabel('Compositor');
        assert.equal(await composer.inputValue(), 'Corrigida E2E');
        assert.equal(await composer.isEditable(), false, 'a corrected field is read-only');
        assert(await page.locator('.enviar-file-value').count() > 0, 'the file\'s data is shown');
        // Retitling the version does not move it to another score.
        await page.getByLabel('Título').fill('Título novo E2E');
        await page.getByRole('button', { name: /^Formatar/ }).click();
        await page.getByText(/^1 parte ajustada/).waitFor({ timeout: 120000 });
        await page.getByRole('button', { name: 'Continuar' }).click();
        await page.locator('.enviar-summary').waitFor();
        assert.match(await page.locator('.enviar-summary').innerText(), /Nova versão de “Ajuste automático E2E”/);
        await page.getByRole('button', { name: 'Enviar partitura' }).click();
        await page.locator('#enviar-feito').waitFor({ timeout: 300000 });
        const score = await doc(`scores/${retitledScoreId}`);
        assert.notEqual(str(score.latestRevisionId), before, 'the same score got the new version');
        assert.equal(str(score.cachedMetadata.mapValue.fields.title), 'Título novo E2E');
        await page.close();
    });
} finally {
    await browser.close();
    server.kill();
}
if (failures.length) {console.log(`${failures.length} case(s) failed: ${failures.join('; ')}`);}
process.exit(failures.length ? 1 : 0);
