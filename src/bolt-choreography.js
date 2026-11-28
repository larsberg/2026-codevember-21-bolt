export const BOLT_COUNT = 224;
export const FLOOR = -4.8;
export const SCENE_SCALE = .35;
export const DROP_DURATION = 3;
const TAU = Math.PI * 2;
const smooth = t => t * t * (3 - 2 * t);

export const BOLT_STATE = Object.freeze({ DROP:'drop', STANDING:'standing', MARCHING:'marching', ROLLERCOASTER:'rollercoaster', SPREAD:'spread' });

export function transitionAmount(elapsed,seconds) {
  return smooth(Math.min(1,elapsed/seconds));
}

export function marchSteps(beats) {
  const whole = Math.floor(beats);
  return whole + smooth(Math.min(1,(beats-whole)/.72));
}

export function applyStandingForce(body, point, weight, amount, liftFraction) {
  const center = body.getWorldCenterOfMass();
  const spin = body.getAngularVelocity();
  const verticalSpeed = body.getLinearVelocity().y;
  const rise = verticalSpeed + spin.z*(point.x-center.x) - spin.x*(point.z-center.z);
  // Ease the pull on a tip already rising. The weight still exceeds the lift
  // at rest, so the bolt settles onto its heavy end under its own weight.
  const lift = liftFraction*weight*amount/(1+.55*Math.max(0,rise)+.65*Math.max(0,verticalSpeed));
  body.applyForce({x:0,y:lift,z:0},point,true);
}

export function makePlaces(random) {
  return Array.from({length:BOLT_COUNT}, (_,i) => {
    // Two independent, center-weighted offsets fill the middle of the heap.
    const x = (random()-random())*4.7, z = (random()-random())*3.9;
    return { x,z,height:4+1.4*random(),
      // Leave enough airtime for the last bolt to land before second three.
      release:i*(DROP_DURATION-.62)/(BOLT_COUNT-1), heading:random()*TAU, tilt:random()*Math.PI };
  });
}
