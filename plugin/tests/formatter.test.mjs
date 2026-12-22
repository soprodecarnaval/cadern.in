import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';

const qml = readFileSync(new URL('../caderninhoFormatter.qml', import.meta.url), 'utf8');
function functions(names, globals) {
  const context = { ...globals };
  for (const name of names) {
    const source = qml.match(new RegExp(`    function ${name}\\([^]*?\\n    }`));
    assert.ok(source, `Missing QML function ${name}`);
    runInNewContext(source[0], context);
  }
  return context;
}

test('real formatter traversal skips tied continuations/rests and keeps singleton offsets finite', () => {
  const chord = tieBack => ({ type: 1, notes: [{ pitch: 34, tieBack, elements: [] }], stem: {} });
  const events = [chord(null), chord({}), { type: 2 }, null];
  const fingerings = [];
  const score = { newCursor() {
    let index = 0;
    return { rewind() { index = 0; }, next() { index++; },
      get element() { return events[index]; },
      get segment() { return index < events.length ? { annotations: [] } : null; },
      add(el) { fingerings.push(el); } };
  } };
  const formatter = functions(['scoreExtremes', 'getNotePitchOffset', 'cleanFingering', 'griffStaff'], {
    Element: { CHORD: 1, FINGERING: 3, STAFF_TEXT: 4 },
    newElement: type => ({ type }), log: () => {},
    minOffset: -1, multiNoteOffset: -2.3, pitchOffsetScale: -5,
  });
  const pitches = [];
  formatter.griffStaff(score, 0, pitch => { pitches.push(pitch); return '0'; });
  assert.deepEqual(pitches, [34]);
  assert.deepEqual(fingerings, [{ type: 3, text: '0', offsetY: -1 }]);
  assert.equal(events[0].stem.stemDirection, 2);
  assert.equal(events[1].stem.stemDirection, 2);
});

test('all-parts traversal processes available excerpt scores', () => {
  const first = { name: 'Bb tuba' };
  const second = { name: 'Eb tuba' };
  const formatter = functions(['forAllParts'], {
    curScore: { excerpts: [{ partScore: first }, { partScore: null }, { partScore: second }] },
  });
  const visited = [];
  formatter.forAllParts(score => visited.push(score));
  assert.deepEqual(visited, [first, second]);
});

test('cleanFingering removes only FINGERING elements and preserves STAFF_TEXT annotations', () => {
  const fingeringEl = { type: 3 };
  const otherEl = { type: 99 };
  const staffText = { type: 4, text: 'Allegro' };
  const removed = [];
  const score = {
    newCursor() {
      let done = false;
      return {
        rewind() { done = false; },
        next() { done = true; },
        get segment() { return done ? null : { annotations: [staffText] }; },
        get element() { return done ? null : { type: 1, notes: [{ elements: [fingeringEl, otherEl] }] }; },
      };
    },
  };
  const formatter = functions(['cleanFingering'], {
    Element: { CHORD: 1, FINGERING: 3, STAFF_TEXT: 4 },
    removeElement: el => removed.push(el),
    log: () => {},
  });
  formatter.cleanFingering(score, 0);
  assert.deepEqual(removed, [fingeringEl]);
});

test('adjustment loops terminate within bounds when npages never crosses 1', () => {
  function makeScore(npages, initialFontSize, initialSpatium) {
    let fontSize = initialFontSize;
    let spatium = initialSpatium;
    const segment = { leadingSpace: 0.5, next: null };
    return {
      npages,
      startCmd() {},
      endCmd() {},
      firstSegment() { return segment; },
      style: {
        value(key) { return key === 'fingeringFontSize' ? fontSize : spatium; },
        setValue(key, val) {
          if (key === 'fingeringFontSize') fontSize = val;
          else if (key === 'spatium') spatium = val;
        },
      },
      get leadingSpace() { return segment.leadingSpace; },
    };
  }

  const formatter = functions(
    ['setFingeringFontSize', 'adjustFingeringFontSize', 'setSpatium', 'adjustSpatium', 'setLeadingSpace', 'adjustLeadingSpace'],
    { fingeringFontSizeVal: { value: 0 } },
  );

  // npages > 1 never drops to 1 -> hits floor
  const multiPage = makeScore(2, 10, 1.5);
  formatter.adjustFingeringFontSize(multiPage);
  assert.ok(multiPage.style.value('fingeringFontSize') >= 7);
  formatter.adjustSpatium(multiPage);
  assert.ok(multiPage.style.value('spatium') >= 0.5);
  formatter.adjustLeadingSpace(multiPage);
  assert.ok(multiPage.leadingSpace >= -1.0);

  // npages <= 1 never grows to 2 -> hits ceiling
  const singlePage = makeScore(1, 20, 4.5);
  formatter.adjustFingeringFontSize(singlePage);
  assert.ok(singlePage.style.value('fingeringFontSize') <= 24);
  formatter.adjustSpatium(singlePage);
  assert.ok(singlePage.style.value('spatium') <= 5.0);
  formatter.adjustLeadingSpace(singlePage);
  assert.ok(singlePage.leadingSpace <= 3.0);
});

test('MS4 autoplace mode sets 7.5pt, keeps natural stems, omits offsetY, and deduplicates per measure/rest while preserving ties', () => {
  const m1 = { id: 1 };
  const m2 = { id: 2 };
  const chord = (pitch, tieBack, measure) => ({
    measure,
    element: { type: 1, notes: [{ pitch, tieBack, elements: [] }], stem: { stemDirection: 0 } },
  });
  const rest = measure => ({ measure, element: { type: 2 } });
  const events = [
    chord(60, null, m1),
    chord(60, null, m1),
    chord(62, null, m1),
    chord(62, {}, m1),
    chord(62, null, m1),
    rest(m1),
    chord(62, null, m1),
    chord(62, null, m2),
  ];
  const fingerings = [];
  const styleValues = {};
  let startCmdCalls = 0;
  let endCmdCalls = 0;
  const spinBoxWrites = [];
  const fingeringFontSizeVal = {
    _value: 10,
    get value() { return this._value; },
    set value(v) {
      // Simulate QtQuick.Controls 2.15 SpinBox int coercion triggering onValueChanged.
      const coerced = Math.trunc(v);
      this._value = coerced;
      spinBoxWrites.push(coerced);
      styleValues.fingeringFontSize = coerced;
    },
  };
  const score = {
    style: {
      value(k) { return styleValues[k]; },
      setValue(k, v) { styleValues[k] = v; },
    },
    startCmd() { startCmdCalls++; },
    endCmd() { endCmdCalls++; },
    newCursor() {
      let index = 0;
      return {
        rewind() { index = 0; },
        next() { index++; },
        get measure() { return index < events.length ? events[index].measure : null; },
        get element() { return index < events.length ? events[index].element : null; },
        get segment() { return index < events.length ? { annotations: [] } : null; },
        add(el) { fingerings.push(el); },
      };
    },
  };
  const formatter = functions(['scoreExtremes', 'getNotePitchOffset', 'cleanFingering', 'griffStaff'], {
    Element: { CHORD: 1, REST: 2, FINGERING: 3, STAFF_TEXT: 4 },
    newElement: type => ({ type }),
    log: () => {},
    minOffset: -1,
    multiNoteOffset: -2.3,
    pitchOffsetScale: -5,
    ms4AutoplaceCheckbox: { checked: true },
    fingeringFontSizeVal,
  });
  const asked = [];
  formatter.griffStaff(score, 0, pitch => { asked.push(pitch); return `p${pitch}`; });
  assert.deepEqual(asked, [60, 62, 62, 62]);
  assert.equal(styleValues.fingeringFontSize, 7.5);
  assert.deepEqual(spinBoxWrites, []);
  assert.equal(startCmdCalls, 0);
  assert.equal(endCmdCalls, 0);
  assert.match(qml, /id:\s*fingeringFontSizeVal[^}]*onValueModified:/);
  assert.doesNotMatch(qml, /id:\s*fingeringFontSizeVal[^}]*onValueChanged:/);
  assert.deepEqual(fingerings, [
    { type: 3, text: 'p60', autoplace: true },
    { type: 3, text: 'p62', autoplace: true },
    { type: 3, text: 'p62', autoplace: true },
    { type: 3, text: 'p62', autoplace: true },
  ]);
  for (const ev of events) {
    if (ev.element.stem) {
      assert.equal(ev.element.stem.stemDirection, 0);
    }
  }
});
