import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { createScore } from '../src/score.js';
import { defaultSetup } from '../src/settings.js';

// The published browser bundle installs pointer listeners on import. Its pattern evaluator
// and scheduler run directly in Node with a clock and output supplied by the test.
globalThis.window = new EventTarget();
globalThis.document = new EventTarget();
const strudel = await import('@strudel/web/dist/index.mjs');
const source = await readFile(new URL('../src/va-pensiero.strudel', import.meta.url), 'utf8');

test('the complete Strudel chorus plays once, keeps time through a pause and rewinds with the pile', async () => {
  const music = [], impacts = [];
  let advanceScheduler, compiled, roomResets = 0;
  const context = Object.assign(new EventTarget(), {
    currentTime: 1, state: 'running',
    async suspend() { this.state = 'suspended'; },
    async resume() { this.state = 'running'; this.dispatchEvent(new Event('statechange')); },
    async close() { this.state = 'closed'; },
  });
  const api = {
    ...strudel,
    getAudioContext: () => context,
    async initAudio() {},
    registerSynthSounds() {},
    webaudioRepl(options) {
      compiled = strudel.repl({
        ...options, getTime: () => context.currentTime,
        setInterval(fn) { advanceScheduler = fn; return 1; },
        clearInterval() { advanceScheduler = undefined; },
      });
      return compiled;
    },
    async webaudioOutput(hap) { music.push(hap); },
    async superdough(...args) { impacts.push(args); },
    resetGlobalEffects() { roomResets++; },
  };
  const score = createScore(async () => api, async () => source);
  const { audio, bassVoice } = defaultSetup();
  const impact = { speed: 3, point: { x: 1 }, pair: 2 };
  const advance = (seconds) => {
    for (let i = 0; i < Math.ceil(seconds * 10); i++) {
      if (context.state === 'running') context.currentTime += .1;
      advanceScheduler?.();
      score.tick();
    }
  };
  try {
    score.configure(audio, bassVoice, true);
    await setImmediate();
    assert.equal(compiled.scheduler.cps, 54 / 240);
    const pattern = compiled.scheduler.pattern;
    const haps = pattern.queryArc(0, 51).filter(h => h.hasOnset());
    for (let bar = 0; bar < 51; bar++) {
      const sounded = haps.some(h => Math.floor(+h.whole.begin) === bar);
      assert.equal(sounded, bar !== 10, 'printed bar ' + (bar + 1));
    }
    const voices = haps.filter(h => h.value.vib);
    const firstVoice = voices.find(h => h.value.note === 'a#4');
    assert.equal(+firstVoice.whole.begin, 11.75);
    assert.ok(voices.every(h => h.whole.begin >= 11.75));
    assert.deepEqual(voices.filter(h => +h.whole.begin === 28).map(h => h.value.note).sort(),
      ['c#3','c#5','e#5','g#4']);
    const held = voices.filter(h => +h.whole.begin === 48);
    assert.equal(held.length, 4);
    assert.ok(held.every(h => +h.endClipped === 49.25));
    assert.equal(pattern.queryArc(51, 53).length, 0);

    score.tick();
    await setImmediate();
    assert.ok(music.length > 0);
    assert.equal(music[0].value.gain, haps[0].value.gain * audio.volume);
    score.strike(impact);
    score.strike(impact);
    assert.equal(impacts.length, 1);
    const [[tone, when, duration]] = impacts;
    assert.equal(tone.note, bassVoice.note + 12);
    assert.ok(tone.pan > .5 && when > context.currentTime);
    assert.equal(duration, bassVoice.hold);

    advance(60);
    score.configure(audio, bassVoice, false);
    assert.equal(score.state.running, false);
    const pausedBar = score.state.bar;
    const pausedNotes = music.length;
    assert.ok(pausedBar > 12);
    advance(10);
    score.strike(impact);
    assert.equal(impacts.length, 1);
    assert.equal(music.length, pausedNotes);
    assert.equal(score.state.bar, pausedBar);

    score.configure(audio, { ...bassVoice, level: 0 }, true);
    advance(175);
    assert.ok(score.finished);
    assert.equal(score.state.bar, 51);
    assert.ok(music.some(h => +h.whole.begin === 50 && h.value.note === 'f#2'));
    score.strike(impact);
    assert.equal(impacts.length, 1);
    assert.equal(advanceScheduler, undefined);

    score.reset();
    assert.equal(roomResets, 1);
    assert.equal(score.finished, false);
    assert.equal(score.state.bar, 1);
    const previousNotes = music.length;
    score.tick();
    await setImmediate();
    assert.ok(score.state.musicNotes > 0);
    assert.equal(+music[previousNotes].whole.begin, 0);
    assert.equal(music[previousNotes].value.note, 'g#3');
  } finally {
    score.dispose();
  }
});
