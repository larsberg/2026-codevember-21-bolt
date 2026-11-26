import { resumeAudioContext } from './audio-autoplay.js';

const chorusBars = 51;
const loadChorus = async () => (await import('./va-pensiero.strudel?raw')).default;

export function createScore(load = () => import('@strudel/web'), readChorus = loadChorus) {
  let api, context, pending, activation, audio, voice, repl, starting;
  let wanted = false, ready = false, disposed = false, hits = 0, nextStrike = 0;
  let finished = false, musicNotes = 0;
  let tempo = 1, baseCps;

  function unlock() {
    if (!wanted || !context || context.state === 'running' || activation) return;
    const request = resumeAudioContext(context);
    activation = request;
    request.ready.catch(console.warn).finally(() => {
      if (activation === request) activation = undefined;
    });
  }

  async function prepare() {
    api = await load();
    if (disposed) return;
    context = api.getAudioContext();
    unlock();
    await api.initAudio({ disableWorklets: true, maxPolyphony: 40 });
    if (disposed) return;
    api.registerSynthSounds();
    // Use the sketch's existing audio context and gesture handling for both voices and impacts.
    repl = api.webaudioRepl({
      audioContext: context,
      transpiler: api.transpiler,
      defaultOutput(hap, deadline, duration, cps, time) {
        const mixed = hap.withValue(value => ({ ...value, gain: value.gain * audio.volume }));
        musicNotes++;
        return api.webaudioOutput(mixed, deadline, duration, cps, time);
      },
    });
    await api.evalScope({ mini: api.mini, note: api.note, stack: api.stack, slowcat: api.slowcat });
    const pattern = await repl.evaluate(await readChorus(), false);
    if (!pattern) throw repl.state.evalError ?? new Error('Could not read the chorus.');
    if (disposed) return;
    baseCps = repl.scheduler.cps;
    repl.setCps(baseCps * tempo);
    ready = true;
    if (wanted) unlock();
    else if (context.state === 'running') await context.suspend();
  }

  const running = () => !!(wanted && ready && context?.state === 'running');
  const position = () => finished ? chorusBars : Math.min(chorusBars, Math.max(0, repl?.scheduler.now() || 0));
  const chord = [0, 7, 12, 15, 19, 24, 27];

  return {
    // The native Strudel scheduler runs on the audio clock, independently of physics or rendering.
    tick() {
      if (!running() || finished) return false;
      if (!repl.scheduler.started && !starting) {
        starting = repl.start().catch(console.warn).finally(() => { starting = undefined; });
      } else if (repl.scheduler.started && repl.scheduler.now() >= chorusBars) {
        finished = true;
        repl.stop();
        return true;
      }
      return false;
    },
    strike({ speed, point, pair }) {
      if (!running() || !voice.level || context.currentTime < nextStrike) return;
      const when = context.currentTime + .012;
      const strength = Math.min(1, speed / 4.8);
      const note = voice.note + chord[pair % chord.length];
      const level = audio.volume * voice.level * strength;
      nextStrike = when + .075;
      hits++;
      void api.superdough({
        s: voice.waveform, note, gain: level, pan: Math.max(.1, Math.min(.9, .5 + point.x * .12)),
        attack: voice.attack, decay: voice.decay, sustain: voice.sustain, release: voice.release,
        cutoff: voice.cutoff * (.5 + strength), resonance: voice.resonance,
        lpenv: voice.sweep, lpattack: .004, lpdecay: .13, lpsustain: .15,
        fmi: 1.3 + strength * 2.2, fmh: 2.76, fmattack: .003, fmdecay: .11, fmsustain: .06,
        room: .18, roomsize: 1.1, roomlp: 1900, orbit: 2,
      }, when, voice.hold).catch(console.warn);
    },
    reset() {
      nextStrike = 0;
      finished = false;
      musicNotes = 0;
      if (ready) {
        repl.stop();
        api.resetGlobalEffects();
      }
    },
    configure(value, tone, playing, speed = 1) {
      audio = value;
      voice = tone;
      tempo = speed;
      if (ready) repl.setCps(baseCps * tempo);
      wanted = !disposed && playing && value.enabled && value.volume > 0;
      if (wanted) {
        pending ??= prepare().catch(error => { pending = undefined; console.warn(error); });
        unlock();
      } else {
        activation?.cancel();
        activation = undefined;
        if (context?.state === 'running') void context.suspend().catch(console.warn);
      }
    },
    get finished() { return finished; },
    get cycle() { return position(); },
    get audible() { return running() && repl.scheduler.started && !finished; },
    get state() {
      const cycle = position();
      return { engine: 'Strudel', running: running(), notes: hits, musicNotes, finished,
        bar: Math.min(chorusBars, Math.floor(cycle) + 1), bars: chorusBars };
    },
    dispose() {
      disposed = true;
      wanted = false;
      repl?.stop();
      activation?.cancel();
      if (context && context.state !== 'closed') void context.close().catch(console.warn);
    },
  };
}
