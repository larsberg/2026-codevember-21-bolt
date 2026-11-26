import { PlaneGeometry, Vector3 } from 'three';

export const COLUMNS = 16, ROWS = 14, BOLT_COUNT = COLUMNS * ROWS;
export const FLOOR = -4.8;
const TAU = Math.PI * 2;
const smooth = t => t * t * (3 - 2 * t);

// Printed bar numbers, followed by march, sway, levitation, and mesh attraction.
// Fractional bars cue a pickup, release, or breath within the measure.
const cues = [
  [1,0,0,0,0], [1.55,.65,0,0,0], [3,.83,0,0,0], [5,.35,.18,0,0],
  [6,.94,0,.08,0], [8,1,0,.16,0], [9,.38,.40,.16,0], [10,.14,.18,.10,0],
  [10.75,0,0,0,0], [12,0,0,0,0], [12.75,0,.25,0,0], [14,0,.79,0,0],
  [16.5,0,.52,.06,0], [19,0,.94,.20,0], [20.5,0,.38,.08,0],
  [21,.47,.40,.05,0], [23,.80,.46,.17,0], [24.5,.18,.52,.20,0],
  [26,0,.70,.32,0], [27.5,0,.55,.68,.08], [28.7,0,.15,1,.62],
  [29,0,.04,.96,1], [30,0,.18,.75,.78], [31,.34,.12,.13,.04],
  [32,.50,.08,.24,.05], [33,0,.08,.94,1], [34,0,.16,.72,.85],
  [35,.20,.34,.24,.12], [36,0,.28,.15,0], [38,0,.44,.34,0],
  [40,0,.56,.64,.15], [41,0,.76,.75,.31], [43,0,.52,.91,.58],
  [44,0,.24,.99,.79], [45,0,0,1,1], [46,0,.20,.73,.70],
  [47,0,.08,.90,.93], [48,0,.32,.50,.42], [49,0,.21,.18,.05],
  [50,0,.06,0,0], [50.85,0,0,0,0], [52,0,0,0,0],
];

export function movementAt(cycle) {
  const bar = Math.max(1, Math.min(52, cycle + 1));
  const end = cues.findIndex(cue => cue[0] >= bar);
  const a = cues[Math.max(0,end-1)], b = cues[end];
  const t = smooth((bar-a[0]) / (b[0]-a[0] || 1));
  // The answering gestures of the Largo leave full quarter rests. Plant the
  // formation for those beats and let it breathe back into the following attack.
  const measure = Math.floor(bar), beatInBar = bar-measure;
  const rest = measure === 1 || measure === 3 ? .25 : measure >= 6 && measure <= 8 ? .75 : -1;
  let activity = 1;
  if (rest >= 0 && beatInBar > rest-.13) {
    activity = beatInBar < rest ? smooth((rest-beatInBar)/.13) : smooth(Math.min(1,Math.max(0,(beatInBar-rest-.25)/.11)));
  }
  if (measure >= 7 && measure <= 9) activity *= smooth(Math.min(1,beatInBar/.11));
  const mix = i => (a[i] + (b[i] - a[i]) * t) * activity;
  const march = mix(1), sway = mix(2), lift = mix(3), mesh = mix(4);
  const dominant = Math.max(march,sway,lift,mesh);
  const mode = !dominant ? 'flat' : mesh >= .58 ? 'mesh' : dominant === lift ? 'hover' : dominant === march ? 'march' : 'sway';
  const swell = smooth(Math.max(0,Math.min(1,(bar-39)/6))) * smooth(Math.max(0,Math.min(1,(49-bar)/2)));
  return { march, sway, lift, mesh, swell, mode, beat: cycle * 4 };
}

// The floor formation follows concentric tangents. Pair each resting place with a
// nearby parade slot once, so a change of formation takes local routes through the cast.
export function makePlaces(random) {
  const rows = [5,8,10,13,15,17,20,22,25,27,30,32];
  const places = [];
  for (const count of rows) {
    const offset = random() * TAU;
    for (let j = 0; j < count; j++) {
      const angle = offset + TAU*j/count;
      const r = count * .53 + (random() - .5) * .10;
      places.push({ x: Math.cos(angle)*r, z: Math.sin(angle)*r,
        heading: angle + Math.PI/2 + (random()-.5)*.13, roll: random()*TAU });
    }
  }
  const slots = Array.from({ length: BOLT_COUNT }, (_, index) => {
    const col = index % COLUMNS, row = Math.floor(index/COLUMNS);
    return { index, col, row, x: (col-7.5)*1.69 + (row%2-.5)*.48, z: (row-6.5)*1.75 };
  });
  const pairs = [];
  for (const [i,p] of places.entries()) for (const s of slots) {
    pairs.push({ i, s, d: (p.x-s.x)**2 + (p.z-s.z)**2 });
  }
  pairs.sort((a,b) => a.d-b.d);
  const assigned = new Set();
  for (const {i,s} of pairs) if (!places[i].slot && !assigned.has(s.index)) {
    places[i].slot = s;
    assigned.add(s.index);
  }
  return places;
}

// Each bolt owns one vertex of the same deforming, indexed sheet. The sheet lives
// in physics space and is never submitted to the renderer.
export function createAttractor() {
  const geometry = new PlaneGeometry(2, 2, COLUMNS-1, ROWS-1);
  const vertices = geometry.attributes.position;
  const along = new Vector3(), across = new Vector3(), other = new Vector3();
  return {
    update(beat,swell) {
      const breath = beat * TAU / 32;
      for (let j=0; j<ROWS; j++) for (let i=0; i<COLUMNS; i++) {
        const u = i/(COLUMNS-1)*2-1, v = j/(ROWS-1)*2-1;
        const angle = u*1.39 + .12*v*Math.sin(breath);
        const twist = .70*Math.sin(1.55*u + breath*.50);
        const radius = 11.3 + 1.35*swell + v*5.6*Math.sin(twist);
        vertices.setXYZ(j*COLUMNS+i, radius*Math.sin(angle),
          FLOOR + 1.7 + (radius+3.2*swell)*Math.cos(angle) + .96*Math.sin(3*u + 2*v + breath),
          v*7.1*Math.cos(twist) + 2.2*Math.sin(2.4*u+breath*.65));
      }
    },
    sample({index,col,row}, point, tangent) {
      point.fromBufferAttribute(vertices,index);
      along.fromBufferAttribute(vertices,index+(col<COLUMNS-1?1:0))
        .sub(other.fromBufferAttribute(vertices,index-(col>0?1:0))).normalize();
      across.fromBufferAttribute(vertices,index+(row<ROWS-1?COLUMNS:0))
        .sub(other.fromBufferAttribute(vertices,index-(row>0?COLUMNS:0))).normalize();
      tangent.copy(along).addScaledVector(across,.53).normalize();
    },
    dispose() { geometry.dispose(); },
  };
}

const marchAxis = new Vector3(), swayAxis = new Vector3(), meshAxis = new Vector3(), meshPoint = new Vector3();
export function targetPose(bolt, cue, sheet, point, axis) {
  const { place: p, home, flatAxis, halfLength } = bolt;
  const { slot } = p;
  const { march, sway, lift, mesh, beat } = cue;
  const phase = Math.PI * beat;
  const stride = Math.sin(phase + (slot.row % 2)*Math.PI);
  const rock = Math.sin(phase*.50);
  const ranks = Math.max(march,sway*.78,lift*.68,mesh);
  const upright = Math.min(1, 1.4*(march+sway+lift));
  marchAxis.set(.37 + march*.28*stride, 1, march*.19*stride).normalize();
  swayAxis.set(.15+.78*rock, 1, .26*rock).normalize();
  axis.copy(flatAxis).lerp(marchAxis, upright).lerp(swayAxis, sway).normalize();
  point.copy(home);
  point.x += (slot.x-home.x)*ranks + march*(.83*stride + 1.65*Math.sin(phase*.25)) + sway*1.22*rock;
  point.z += (slot.z-home.z)*ranks + march*(1.32*Math.sin(phase*.125) + .30*stride);
  point.y = FLOOR + (home.y-FLOOR)*Math.sqrt(Math.max(0,1-axis.y*axis.y)) + halfLength*Math.abs(axis.y)
    + march*1.16*Math.max(0,stride)
    + lift*(4.85 + .72*Math.sin(phase*.12 - slot.col*.12) + .46*Math.cos(slot.row*.34));
  if (mesh > 0) {
    sheet.sample(slot,meshPoint,meshAxis);
    point.lerp(meshPoint,mesh);
    axis.lerp(meshAxis,mesh).normalize();
  }
}
