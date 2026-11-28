import { resumeAudioContext } from './audio-autoplay.js';
import { CHORUS_BARS as chorusBars, SCORE_CPS } from './score-cues.js';

const loadChorus = async () => (await import('./va-pensiero.strudel?raw')).default;
export function createScore(load = () => import('@strudel/web'), readChorus = loadChorus) {
  let api, context, pending, activation, audio, repl, starting;
  let wanted = false, silentPlayback = false, ready = false, disposed = false;
  let finished = false, musicNotes = 0;
  let tempo = 1, baseCps;
  let chorus;
  let offset = 0, seekRevision = 0;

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
    chorus = await repl.evaluate(await readChorus(), false);
    if (!chorus) throw repl.state.evalError ?? new Error('Could not read the chorus.');
    if (disposed) return;
    baseCps = repl.scheduler.cps;
    repl.setCps(baseCps * tempo);
    ready = true;
    if (wanted) unlock();
    else if (context.state === 'running') await context.suspend();
  }

  const running = () => !!(wanted && ready && context?.state === 'running');
  const position = () => finished ? chorusBars : Math.min(chorusBars, offset + Math.max(0, repl?.scheduler.now() || 0));

  function seek(cycle) {
    if (!Number.isFinite(cycle)) return;
    offset = Math.max(0,Math.min(chorusBars,cycle));
    finished = offset === chorusBars;
    seekRevision++;
    if (ready) {
      repl.stop();
      api.resetGlobalEffects();
    }
  }

  async function startAtOffset(revision) {
    // Shift the evaluated score through Strudel's Pattern API. Its scheduler
    // starts at zero and the transport reports the original score position.
    await repl.setPattern(offset > 0 ? chorus.early(offset) : chorus,false);
    if (revision !== seekRevision || !running() || finished) return;
    await repl.start();
    if (revision !== seekRevision) repl.stop();
  }

  return {
    // The native Strudel scheduler runs on the audio clock, independently of physics or rendering.
    tick(dt = 0) {
      if (silentPlayback && !finished) {
        offset = Math.min(chorusBars,offset + dt*SCORE_CPS*tempo);
        finished = offset === chorusBars;
        return finished;
      }
      if (!running() || finished) return false;
      if (!repl.scheduler.started && !starting) {
        starting = startAtOffset(seekRevision).catch(console.warn).finally(() => { starting = undefined; });
      } else if (repl.scheduler.started && position() >= chorusBars) {
        finished = true;
        repl.stop();
        return true;
      }
      return false;
    },
    reset() {
      musicNotes = 0;
      seek(0);
    },
    seek,
    configure(value, playing, speed = 1) {
      const nextSilent = !disposed && playing && value.enabled && value.volume === 0;
      if (nextSilent && !silentPlayback && (repl?.scheduler.started || starting)) seek(position());
      silentPlayback = nextSilent;
      audio = value;
      tempo = speed;
      if (ready) repl.setCps(baseCps * tempo);
      wanted = !disposed && playing && value.enabled && value.volume > 0;
      if (wanted) {
        pending ??= prepare().catch(error => { pending = undefined; console.warn(error); });
        unlock();
      } else {
        activation?.cancel();
        activation = undefined;
        if (context?.state === 'running') void context.suspend().then(unlock).catch(console.warn);
      }
    },
    get finished() { return finished; },
    get cycle() { return position(); },
    get audible() { return running() && repl.scheduler.started && !finished; },
    get advancing() { return silentPlayback || this.audible; },
    get state() {
      const cycle = position();
      return { engine: 'Strudel', running: running(), musicNotes, finished,
        bar: Math.min(chorusBars, Math.floor(cycle) + 1), bars: chorusBars };
    },
    dispose() {
      disposed = true;
      wanted = false;
      seekRevision++;
      repl?.stop();
      activation?.cancel();
      if (context && context.state !== 'closed') void context.close().catch(console.warn);
    },
  };
}
