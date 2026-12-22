import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';

function loadLibrary(name, imports = {}) {
  const source = readFileSync(new URL(`../${name}`, import.meta.url), 'utf8')
    .replace(/^\.(pragma|import).*$/gm, '');
  const context = { ...imports };
  runInNewContext(source, context, { filename: name });
  return context;
}

const Fingerings = loadLibrary('fingerings.js');
const instruments = loadLibrary('musescoreInstruments.js', { Fingerings });

test('all supported brass use positions by default across the MIDI range', () => {
  const instrumentsAndOpenPitches = [
    ['trumpet', 58], ['bb-trumpet', 58], ['brass.trumpet.bflat', 58], ['brass.trumpet', 58], ['c-trumpet', 60],
    ['euphonium', 46], ['brass.euphonium', 46], ['euphonium-treble', 46],
    ['bb-tuba', 34], ['bb-tuba-treble', 34], ['sousaphone', 34], ['bb-sousaphone', 34],
    ['bb-sousaphone-treble', 34], ['tuba', 34], ['brass.tuba', 34],
    ['bass-eb-tuba', 39], ['eb-tuba', 39], ['eb-tuba-treble', 39],
    ['brass.trombone', 46], ['trombone', 46], ['brass.trombone.tenor', 46],
  ];
  for (const [id, openPitch] of instrumentsAndOpenPitches) {
    const position = instruments.getGriffFn(id, null);
    assert.equal(position(openPitch), '1', id);
    for (let pitch = 0; pitch <= 127; pitch++) {
      assert.match(position(pitch), /^[1-7]?$/, `${id}: ${pitch}`);
    }
  }
});

test('sousaphone aliases match Bb tuba across MIDI range and fingering options', () => {
  for (const useValveFingerings of [false, true]) {
    for (const breakLine of [false, true]) {
      const tuba = instruments.getGriffFn('bb-tuba', null, useValveFingerings, breakLine);
      for (const id of ['sousaphone', 'bb-sousaphone']) {
        const sousaphone = instruments.getGriffFn(id, null, useValveFingerings, breakLine);
        for (let pitch = 0; pitch <= 127; pitch++) {
          assert.equal(sousaphone(pitch), tuba(pitch), `${id}: ${pitch}`);
        }
      }
    }
  }
});

test('valve fingering is opt-in; line breaks only affect valve combinations', () => {
  for (const [id, lowest] of [['bb-trumpet', 52], ['c-trumpet', 54], ['bb-tuba', 28],
    ['bass-eb-tuba', 33], ['sousaphone', 28], ['euphonium', 40]]) {
    const positions = instruments.getGriffFn(id, null, false, true);
    const valves = instruments.getGriffFn(id, null, true);
    const combinations = ['123', '13', '23', '12', '1', '2', '0'];
    combinations.forEach((combination, i) => {
      assert.equal(positions(lowest + i), String(7 - i), id);
      assert.equal(valves(lowest + i), combination, id);
    });
    assert.equal(instruments.getGriffFn(id, null, true, true)(lowest), '1\n2\n3', id);
    assert.equal(positions(lowest - 1), '', id);
  }
});

test('the valve option does not change slide positions', () => {
  const positions = instruments.getGriffFn('trombone', null, false);
  const withValveOption = instruments.getGriffFn('trombone', null, true, true);
  for (let pitch = 0; pitch <= 127; pitch++) {
    assert.equal(withValveOption(pitch), positions(pitch), `${pitch}`);
  }
});

test('dynamic trombone state stays independent per staff', () => {
  const first = instruments.getGriffFn('trombone', null, false, false, true);
  const second = instruments.getGriffFn('trombone', null, false, false, true);
  assert.equal(first(41), '6');
  assert.equal(first(53), '6');
  assert.equal(second(53), '1');
  assert.equal(instruments.getGriffFn('trombone', null, false, false, false)(53), '1');
});

test('unsupported instruments produce no fingering function', () => {
  assert.equal(instruments.getGriffFn('unknown', null, false, false), null);
});

test('explicit IDs select modes and tuning even when part labels disagree', () => {
  const cases = [
    ['bb-tuba', 'Bb', 'concert-octave'],
    ['bb-tuba-treble', 'Bb', 'transposed-treble'],
    ['sousaphone', 'Bb', 'concert-octave'],
    ['bb-sousaphone-treble', 'Bb', 'transposed-treble'],
    ['bass-eb-tuba', 'Eb', 'concert-octave'],
    ['eb-tuba', 'Eb', 'concert-octave'],
    ['eb-tuba-treble', 'Eb', 'transposed-treble'],
  ];
  for (const [id, tuning, mode] of cases) {
    const policy = instruments.getTubaPolicy(id, { longName: tuning === 'Bb' ? 'E♭ Tuba' : 'Bb Tuba' });
    assert.equal(policy.tuning, tuning);
    assert.equal(policy.mode, mode);
  }
  assert.equal(instruments.getTubaPolicy('bb-sousaphone').mode, 'transposed-bass');
  assert.equal(instruments.getTubaPolicy('tuba').mode, 'concert-octave');
  assert.equal(instruments.getTubaPolicy('tuba').tuning, 'Bb');
  assert.equal(instruments.getTubaPolicy('tuba', { shortName: 'E♭' }).tuning, 'Eb');
  assert.equal(instruments.getTubaPolicy('brass.tuba', { partName: 'Eb' }).tuning, 'Eb');
  for (const id of ['c-tuba', 'bass-f-tuba', 'unknown', 'toString']) {
    assert.equal(instruments.getTubaPolicy(id), null);
  }
});

test('Bb open harmonics and valve reference notes are independent of notation mode', () => {
  for (const id of ['tuba', 'bb-tuba', 'bb-tuba-treble', 'sousaphone', 'bb-sousaphone-treble']) {
    const valves = instruments.getGriffFn(id, null, true, false);
    const positions = instruments.getGriffFn(id, null);
    for (const pitch of [34, 41, 46, 50, 53, 58]) {
      assert.equal(valves(pitch), '0', `${id}: ${pitch}`);
      assert.equal(positions(pitch), '1', `${id}: ${pitch}`);
    }
    assert.equal(valves(36), '13');
    assert.equal(valves(38), '12');
  }
});

test('Eb concert and treble IDs use Eb sounding-pitch fingerings', () => {
  for (const id of ['bass-eb-tuba', 'eb-tuba', 'eb-tuba-treble']) {
    const valves = instruments.getGriffFn(id, null, true, false);
    const positions = instruments.getGriffFn(id, null);
    for (const pitch of [39, 46, 51, 55, 58, 63]) {
      assert.equal(valves(pitch), '0', `${id}: ${pitch}`);
      assert.equal(positions(pitch), '1', `${id}: ${pitch}`);
    }
    assert.equal(valves(41), '13');
    assert.equal(valves(43), '12');
    assert.equal(valves(34), '13'); // Sounding Bb1, open on Bb tuba, is 1+3 on Eb.
    assert.equal(valves(20), '');
    assert.equal(valves(90), '');
  }
});

test('woodwind Portuguese note names are opt-in and prefer written tpc2 over tpc', () => {
  assert.equal(instruments.getNoteNameFn('flute', false), null);
  assert.equal(instruments.getNoteNameFn('bb-trumpet', true), null);

  const fluteFn = instruments.getNoteNameFn('flute', true);
  assert.equal(fluteFn({ tpc2: -1, tpc: 12 }), 'Sib'); // concert flute fallback to tpc
  assert.equal(fluteFn({ tpc2: 20, tpc: 20 }), 'Fá#');
  assert.equal(fluteFn({ tpc2: 8, tpc: 8 }), 'Solb');

  const tenorFn = instruments.getNoteNameFn('tenor-saxophone', true);
  assert.equal(tenorFn({ tpc2: 14, tpc: 12 }), 'Dó'); // Bb tenor written C (14) vs sounding Bb (12)

  const altoFn = instruments.getNoteNameFn('alto-saxophone', true);
  assert.equal(altoFn({ tpc2: 15, tpc: 12 }), 'Sol'); // Eb alto written G (15) vs sounding Bb (12)

  for (const id of ['bb-clarinet', 'soprano-saxophone', 'baritone-saxophone']) {
    const fn = instruments.getNoteNameFn(id, true);
    assert.equal(fn(14), 'Dó');
  }

  assert.equal(Fingerings.tpcToPortugueseNote(-2), '');
  assert.equal(Fingerings.tpcToPortugueseNote(34), '');
});
