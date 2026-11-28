import { BOLT_STATE, DROP_DURATION } from './bolt-choreography.js';

export const CHORUS_BARS = 51;
export const SCORE_CPS = 54/240;
export const MARCH_START = 5;
export const MARCH_END = 9;
export const FLIGHT_START = 11.75; // First vocal pickup.
export const FLIGHT_END = 20;
export const SPREAD_START = 28; // Arpa d’or, bars 29–36.
export const SPREAD_END = 36;
export const BEATS_PER_BAR = 4;
export const SCORE_CUES = [
  { cycle:0, state:BOLT_STATE.DROP, label:'Drop' },
  { cycle:DROP_DURATION*SCORE_CPS, state:BOLT_STATE.STANDING, label:'Standing' },
  { cycle:MARCH_START, state:BOLT_STATE.MARCHING, label:'Marching' },
  { cycle:MARCH_END, state:BOLT_STATE.STANDING, label:'Standing after march' },
  { cycle:FLIGHT_START, state:BOLT_STATE.ROLLERCOASTER, label:'Rollercoaster' },
  { cycle:FLIGHT_END, state:BOLT_STATE.STANDING, label:'Landing' },
  { cycle:SPREAD_START, state:BOLT_STATE.SPREAD, label:'Spread' },
  { cycle:SPREAD_END, state:BOLT_STATE.STANDING, label:'Standing after spread' },
];

export function cueAt(cycle) {
  return SCORE_CUES.findLast(cue => cue.cycle <= cycle) ?? SCORE_CUES[0];
}
