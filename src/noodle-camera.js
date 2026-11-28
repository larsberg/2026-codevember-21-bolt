import { MathUtils, Quaternion, Spherical, Vector3 } from 'three';
import { FLOOR, SCENE_SCALE } from './bolt-choreography.js';

// Solve the camera and its collider on the same fixed step as the bolt bodies.
// Ground shots retain the user's orbit. The flight boom rides the fourth bone.
export function createNoodleCamera(physics, noodle, view) {
  const baseAim = new Vector3(view.offsetX,view.offsetY+(FLOOR+2)*SCENE_SCALE,view.offsetZ);
  const baseEye = new Vector3().setFromSpherical(new Spherical(view.distance,
    MathUtils.degToRad(90-view.elevation),MathUtils.degToRad(view.yaw))).add(baseAim);
  const position = baseEye.clone(), target = baseAim.clone();
  const head = new Vector3(), mount = new Vector3(), middle = new Vector3();
  const boomEye = new Vector3(), boomAim = new Vector3(), travel = new Vector3();
  const home = noodle.spinePoint(.5), lens = new Vector3(), rotation = new Quaternion();
  const {body} = physics.addBody({body:{type:'kinematic',position:lens.copy(position).divideScalar(SCENE_SCALE)},
    shapes:[{type:'sphere',radius:1.45,friction:.12,restitution:0}]});
  let flight = 0, heading = 0, tracking = false;
  function compose() {
    position.copy(baseEye).add(travel).lerp(boomEye,flight);
    target.copy(baseAim).add(travel).lerp(boomAim,flight);
  }
  return {
    position,target,
    get mounted() { return flight > .001; },
    setBase(eye,aim) {
      baseEye.copy(eye);
      baseAim.copy(aim);
      compose();
    },
    step(dt,marchWeight,flightWeight,extraWidth = 0) {
      flight = flightWeight;
      noodle.spinePoint(.5,middle);
      travel.subVectors(middle,home).multiplyScalar(SCENE_SCALE*.65*marchWeight);
      travel.y = 0;
      if (flight > 0) {
        noodle.spinePoint(1,head);
        noodle.spinePoint(1-3/22,mount);
        const dx = head.x-mount.x, dz = head.z-mount.z;
        if (Math.hypot(dx,dz)>.15) {
          const angle = Math.atan2(dx,dz);
          const turn = Math.atan2(Math.sin(angle-heading),Math.cos(angle-heading));
          heading = tracking ? heading+turn*(-Math.expm1(-5*dt)) : angle;
        }
        const x = Math.sin(heading), z = Math.cos(heading);
        // A shoulder boom leaves room to see the curve between mount and nose.
        boomEye.set(-8*x+9*z,7.5,-8*z-9*x).multiplyScalar(1+.35*extraWidth)
          .add(mount).multiplyScalar(SCENE_SCALE);
        boomAim.copy(mount).lerp(head,.55).lerp(middle,.20+.25*extraWidth/(1+extraWidth)).multiplyScalar(SCENE_SCALE);
        tracking = true;
      } else tracking = false;
      compose();
      lens.copy(position).divideScalar(SCENE_SCALE);
      body.setTargetTransform({position:lens,rotation},dt,true);
    },
  };
}
