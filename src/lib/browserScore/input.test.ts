import { test } from 'vitest';
import assert from 'node:assert/strict';
import { zipSync, unzipSync, strToU8 } from 'fflate';
import { inspect } from './input';
import { ScoreError } from './types';

const xml = strToU8('<museScore version="3.01"><Score><Staff id="1"/></Score></museScore>');
const container = strToU8('<container><rootfiles><rootfile full-path="score.mscx"/></rootfiles></container>');
const archive = (extra: Record<string, Uint8Array> = {}) => zipSync({ 'META-INF/container.xml': container, 'score.mscx': xml, ...extra });
const code = (expected: string) => (error: unknown) => error instanceof ScoreError && error.code === expected;

test('version inspection and compressed/uncompressed XML equivalence', () => {
    assert.equal(inspect(xml, 'mscx').fileVersion, '3.01');
    assert.deepEqual(inspect(archive(), 'mscz').xml, xml);
});
test('reject malformed, entities, wrong format and invalid UTF-8', () => {
    for (const text of ['bad', '<!DOCTYPE a><museScore/>', '<museScore/>', '<museScore version="x"><Score/></museScore>']) {
        assert.throws(() => inspect(strToU8(text), 'mscx'), code('INVALID_INPUT'));
    }
    assert.throws(() => inspect(new Uint8Array([255]), 'mscx'), code('INVALID_INPUT'));
    assert.throws(() => inspect(xml, 'pdf' as 'mscx'), code('UNSUPPORTED_FORMAT'));
    assert.throws(() => inspect(archive(), 'mscx'), code('INVALID_INPUT'));
    assert.throws(() => inspect(xml, 'mscz'), code('INVALID_INPUT'));
});
test('reject archive corruption, unsafe paths and missing or ambiguous score', () => {
    assert.throws(() => inspect(new Uint8Array(), 'mscx'), code('INVALID_INPUT'));
    assert.throws(() => inspect(zipSync({ 'score.mscx': xml }), 'mscz'), code('INVALID_INPUT'));
    assert.throws(() => inspect(archive({ '../escape': xml }), 'mscz'), code('INVALID_INPUT'));
    const broken = archive();
    broken[0] = 0;
    assert.throws(() => inspect(broken, 'mscz'), code('INVALID_INPUT'));
    const roots = strToU8('<container><rootfiles><rootfile full-path="score.mscx"/><rootfile full-path="other.mscx"/></rootfiles></container>');
    assert.throws(() => inspect(archive({ 'META-INF/container.xml': roots, 'other.mscx': xml }), 'mscz'), code('INVALID_INPUT'));
});
test('enforce input and archive limits before engine loading', () => {
    assert.throws(() => inspect(xml, 'mscx', { inputBytes: 8 }), code('RESOURCE_LIMIT'));
    assert.throws(() => inspect(archive(), 'mscz', { expandedBytes: 8 }), code('RESOURCE_LIMIT'));
    assert.throws(() => inspect(archive(), 'mscz', { archiveEntries: 1 }), code('RESOURCE_LIMIT'));
});
test('reject actual inflation beyond forged declared size', () => {
    const bytes = archive({ 'large': new Uint8Array(100000) });
    const view = new DataView(bytes.buffer);
    for (let offset = 0; offset + 46 < bytes.length; offset++) {
        if (view.getUint32(offset, true) === 0x02014b50) {
            const length = view.getUint16(offset + 28, true);
            if (new TextDecoder().decode(bytes.subarray(offset + 46, offset + 46 + length)) === 'large') {
                view.setUint32(offset + 24, 1, true);
            }
        }
    }
    assert.throws(() => inspect(bytes, 'mscz'), code('RESOURCE_LIMIT'));
});
test('resource policy rejects external or missing image paths and retains embedded assets', () => {
    for (const path of ['https://example.com/image.png', '/tmp/image.png', '../image.png', 'Pictures/missing.png']) {
        const source = strToU8('<museScore version="3.01"><Score><Image><path>' + path + '</path></Image></Score></museScore>');
        assert.throws(() => inspect(source, 'mscx'), code('INVALID_INPUT'));
    }
    const source = strToU8('<museScore version="3.01"><Score><Image><path>Pictures/image.png</path></Image></Score></museScore>');
    const bytes = archive({ 'score.mscx': source, 'Pictures/image.png': new Uint8Array([1, 2]) });
    const result = inspect(bytes, 'mscz');
    assert.equal(result.warnings.length, 2);
    assert.deepEqual(inspect(result.bytes, 'mscz').xml, source);
});

test('accept native MSCZ master alongside declared linked-part score entries', () => {
    const roots = strToU8('<container><rootfiles><rootfile full-path="score.mscx"/><rootfile full-path="Excerpts/Piano/Piano.mscx"/></rootfiles></container>');
    assert.equal(inspect(archive({ 'META-INF/container.xml': roots, 'Excerpts/Piano/Piano.mscx': xml }), 'mscz').fileVersion, '3.01');
});
test('convert 4.1+ key signatures to the written key the 4.0 engine reads', () => {
    const modern = strToU8('<museScore version="4.50"><Score><Staff id="1"><Measure><voice>'
        + '<KeySig><concertKey>-1</concertKey></KeySig>'
        + '<KeySig><concertKey>-1</concertKey>\n  <actualKey>2</actualKey>\n</KeySig>'
        + '<KeySig><accidental>3</accidental></KeySig>'
        + '</voice></Measure></Staff></Score></museScore>');
    const result = inspect(modern, 'mscx');
    const text = new TextDecoder().decode(result.bytes);
    assert.match(text, /<KeySig><accidental>-1<\/accidental><\/KeySig>/);
    assert.match(text, /<KeySig><accidental>2<\/accidental>\n<\/KeySig>/);
    assert.match(text, /<KeySig><accidental>3<\/accidental><\/KeySig>/);
    assert.doesNotMatch(text, /concertKey|actualKey/);
    assert.ok(result.warnings.some(w => w.code === 'KEY_SIGNATURES_CONVERTED' && w.message.startsWith('2 ')));
    assert.ok(!inspect(xml, 'mscx').warnings.some(w => w.code === 'KEY_SIGNATURES_CONVERTED'));
});
test('convert 4.6+ part staff links (main staff eids) to the staff numbers the 4.0 engine reads', () => {
    const main = strToU8('<museScore version="4.70"><Score>'
        + '<Part id="1"><Staff>\n<eid>AAA</eid><StaffType/></Staff></Part>'
        + '<Part id="2"><Staff>\n<eid>BBB</eid></Staff><Staff><eid>CCC</eid></Staff></Part>'
        + '<Staff id="1"/><Staff id="2"/><Staff id="3"/></Score></museScore>');
    const part = (body: string) => strToU8(`<museScore version="4.70"><Score><Part id="2">${body}</Part><Staff id="1"><Measure><KeySig><linkedTo>XYZ</linkedTo></KeySig></Measure></Staff></Score></museScore>`);
    const roots = strToU8('<container><rootfiles><rootfile full-path="score.mscx"/></rootfiles></container>');
    const result = inspect(zipSync({ 'META-INF/container.xml': roots, 'score.mscx': main,
        'Excerpts/0_A/0_A.mscx': part('<Staff>\n<eid>p1</eid>\n  <linkedTo>BBB</linkedTo>\n<StaffType/></Staff><Staff><eid>p2</eid><linkedTo>CCC</linkedTo></Staff>'),
        'Excerpts/1_B/1_B.mscx': part('<Staff><eid>p3</eid><linkedTo>gone</linkedTo></Staff>'),
        'Excerpts/2_C/2_C.mscx': part('<Staff id="1"><linkedTo>1</linkedTo></Staff>') }), 'mscz');
    const files = unzipSync(result.bytes);
    const text = (name: string) => new TextDecoder().decode(files[name]);
    assert.match(text('Excerpts/0_A/0_A.mscx'), /<Part id="2"><Staff id="1">\n<eid>p1<\/eid>\n {2}<linkedTo>2<\/linkedTo>\n<StaffType\/><\/Staff><Staff id="2"><eid>p2<\/eid><linkedTo>3<\/linkedTo><\/Staff>/);
    assert.match(text('Excerpts/1_B/1_B.mscx'), /<Staff id="1"><eid>p3<\/eid><\/Staff>/);
    assert.match(text('Excerpts/2_C/2_C.mscx'), /<Staff id="1"><linkedTo>1<\/linkedTo><\/Staff>/);
    // Element links outside the part's staff list are left to the engine.
    assert.match(text('Excerpts/0_A/0_A.mscx'), /<KeySig><linkedTo>XYZ<\/linkedTo><\/KeySig>/);
    assert.ok(result.warnings.some(w => w.code === 'PART_STAFF_LINKS_CONVERTED' && w.message.startsWith('3 ')));
});
test('read saved part names from 4.x excerpt meta tags', () => {
    const part = strToU8('<museScore version="4.50"><Score><metaTag name="partName">FLAUTA</metaTag><metaTag name="workTitle">x</metaTag></Score></museScore>');
    const nameless = strToU8('<museScore version="4.50"><Score><metaTag name="workTitle">x</metaTag></Score></museScore>');
    const result = inspect(archive({ 'Excerpts/0_Flute/0_Flute.mscx': part, 'Excerpts/1_Oboe/1_Oboe.mscx': nameless }), 'mscz');
    assert.deepEqual({ ...result.savedPartNames }, { '0_Flute': 'FLAUTA' });
});
test('3.x inline excerpts: title and the main-score parts their staves link to', () => {
    // Modeled on chuva_suor_cerveja (identical trumpet parts) and ta rocheda (<name> over partName).
    const part = (staff: number, name: string) => `<Part><Staff id="${staff}"/><trackName>${name}</trackName><Instrument><longName>${name}</longName></Instrument></Part>`;
    const excerpt = (tag: string, links: number[], name = '') => `<Score><metaTag name="partName">${tag}</metaTag>`
        + links.map(link => `<Part><Staff id="1"><linkedTo>${link}</linkedTo></Staff><trackName>x</trackName></Part>`).join('')
        + (name ? `<name>${name}</name>` : '') + '</Score>';
    const score = `<museScore version="3.02"><Score>${part(1, 'Flauta')}${part(2, 'Trompete em B♭')}${part(3, 'Trompete em B♭')}`
        + excerpt('PETE_SEM_PIRATA', [2]) + excerpt('PETE_COM_PIRATA', [3]) + excerpt('Trombone 2', [1, 3], 'BONE')
        + '<Score><metaTag name="partName">Unlinked</metaTag><Part><Staff id="1"/></Part></Score></Score></museScore>';
    assert.deepEqual(inspect(strToU8(score), 'mscx').inlineExcerpts, [
        { title: 'PETE_SEM_PIRATA', masterParts: [1] },
        { title: 'PETE_COM_PIRATA', masterParts: [2] },
        { title: 'BONE', masterParts: [0, 2] },
        { title: 'Unlinked', masterParts: [] }
    ]);
});
test('MusicXML: score parts by sound, MuseScore meta tags, public DOCTYPE stripped', () => {
    const text = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 4.0 Partwise//EN" "http://www.musicxml.org/dtds/partwise.dtd">
<score-partwise version="4.0"><work><work-title>Cilada</work-title></work>
<identification><creator type="composer">Tim Maia</creator><source>Refrão</source></identification>
<part-list><score-part id="P1"><part-name>Sax tenor</part-name><part-abbreviation>T. Sax.</part-abbreviation>
<score-instrument id="P1-I1"><instrument-name>Sax tenor</instrument-name><instrument-sound>wind.reed.saxophone.tenor</instrument-sound></score-instrument></score-part>
<score-part id="P2"><part-name>Tuba</part-name></score-part></part-list>
<part id="P1"><measure number="1"/></part><part id="P2"><measure number="1"/></part></score-partwise>`;
    const info = inspect(strToU8(text), 'musicxml');
    assert.equal(info.fileVersion, '4.0');
    assert.deepEqual({ ...info.metaTags }, { workTitle: 'Cilada', source: 'Refrão', composer: 'Tim Maia' });
    assert.deepEqual(info.scoreParts, [
        { partId: 'P1', trackName: 'Sax tenor', instruments: [{ id: '', soundId: 'wind.reed.saxophone.tenor', longName: 'Sax tenor', shortName: 'T. Sax.' }] },
        { partId: 'P2', trackName: 'Tuba', instruments: [] },
    ]);
    assert.ok(!new TextDecoder().decode(info.bytes).includes('DOCTYPE'));
    assert.deepEqual(info.inlineExcerpts, []);
});
test('MusicXML: reject entities, timewise and empty part lists', () => {
    for (const text of [
        '<!DOCTYPE score-partwise [<!ENTITY x "y">]><score-partwise version="4.0"><part-list><score-part id="P1"/></part-list></score-partwise>',
        '<score-timewise version="4.0"><part-list><score-part id="P1"/></part-list></score-timewise>',
        '<score-partwise version="4.0"><part-list/></score-partwise>',
        '<museScore version="4.20"><Score/></museScore>',
    ]) {
        assert.throws(() => inspect(strToU8(text), 'musicxml'), code('INVALID_INPUT'));
    }
});
