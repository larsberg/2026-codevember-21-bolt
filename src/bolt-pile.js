import { DynamicDrawUsage, Group, InstancedMesh, Matrix4, Mesh, PlaneGeometry, Quaternion, ShadowMaterial, Vector3 } from 'three';
import { createBoltInk } from './bolt-ink.js';
import { createBoltModels } from './bolt-models.js';
import { BOLT_COUNT, FLOOR, createAttractor, makePlaces, movementAt, targetPose } from './bolt-choreography.js';
import { createPhysics } from './physics.js';
import { randomSource } from './random.js';

const UP = new Vector3(0,1,0), ONE = new Vector3(1,1,1), ZERO = new Vector3();
const flat = movementAt(0);

export function createBoltPile(settings, onImpact = () => {}) {
  const root = new Group();
  root.name = 'Bolt chorus';
  root.scale.setScalar(.35);
  const ink = createBoltInk(), models = createBoltModels(), sheet = createAttractor();
  const floor = new Mesh(new PlaneGeometry(110,110),new ShadowMaterial({ color:0x4c4235, depthWrite:false }));
  floor.rotation.x = -Math.PI/2;
  floor.position.y = FLOOR;
  floor.receiveShadow = true;
  floor.renderOrder = -1;
  root.add(floor);
  const physics = createPhysics({ gravity: 4, friction: .48 });
  physics.addBody({ body: { type: 'static', position: { x: 0, y: FLOOR-.5, z: 0 } },
    shapes: [{ type: 'box', halfExtents: {x:40,y:.5,z:40} }] });
  const random = randomSource(settings.generation.seed);
  for (let i=models.length-1; i>0; i--) {
    const j = Math.floor(random()*(i+1));
    [models[i],models[j]] = [models[j],models[i]];
  }
  const batches = models.map((model, family) => {
    const count = Math.ceil((BOLT_COUNT-family)/models.length);
    const solid = new InstancedMesh(model.geometry,ink.surface,count);
    const strokes = new InstancedMesh(model.linework,ink.strokes,count);
    solid.instanceMatrix.setUsage(DynamicDrawUsage);
    strokes.instanceMatrix = solid.instanceMatrix;
    solid.name = model.id;
    strokes.name = model.id + ' ink';
    solid.castShadow = solid.receiveShadow = true;
    solid.layers.enable(1);
    solid.frustumCulled = strokes.frustumCulled = false;
    strokes.renderOrder = 2;
    root.add(solid,strokes);
    return { model,solid,strokes };
  });

  const bolts = [], owners = new Map();
  const target = new Vector3(), axis = new Vector3(), delta = new Vector3(), force = new Vector3();
  const rotation = new Quaternion(), error = new Quaternion(), matrix = new Matrix4();
  const places = makePlaces(random);
  for (const [i,place] of places.entries()) {
    const batch = batches[i%batches.length], {model} = batch;
    const flatAxis = new Vector3(Math.cos(place.heading),0,Math.sin(place.heading));
    const roll = new Quaternion().setFromAxisAngle(UP,place.roll);
    const restRotation = new Quaternion().setFromUnitVectors(UP,flatAxis).multiply(roll);
    let bottom = 0;
    for (const shape of model.colliders) for (const p of shape.points)
      bottom = Math.min(bottom,delta.copy(p).applyQuaternion(restRotation).y);
    const home = new Vector3(place.x,FLOOR-bottom,place.z);
    const entry = physics.addBody({ shapes: model.colliders,
      body: { position: home, rotation: restRotation, linearDamping: .12, angularDamping: .3 } });
    for (const shape of entry.shapes) owners.set(shape.getUserData(),i);
    const index = Math.floor(i/models.length);
    batch.solid.setMatrixAt(index,matrix.compose(home,restRotation,ONE));
    bolts.push({ place,home,flatAxis,roll,restRotation,halfLength:model.halfLength,
      body:entry.body,mass:entry.body.getMass(),index,batch });
  }

  let cue = flat, parked = true, finished = false, elapsed = 0, cycle = 0, quiet = 0, strikes = 0;
  let lastStrikeBeat = -1;
  function updateInstances() {
    for (const bolt of bolts) {
      const pose = bolt.body.getTransform();
      matrix.compose(target.copy(pose.position),rotation.copy(pose.rotation).normalize(),ONE);
      bolt.batch.solid.setMatrixAt(bolt.index,matrix);
    }
    for (const {solid} of batches) solid.instanceMatrix.needsUpdate = true;
  }
  function park() {
    for (const {body,home,restRotation} of bolts) {
      body.setTransform(home,restRotation);
      body.setLinearVelocity(ZERO);
      body.setAngularVelocity(ZERO);
      body.setAwake(false);
    }
    parked = true;
  }
  physics.onBeforeStep(() => {
    for (const bolt of bolts) {
      const {body} = bolt, pose = body.getTransform();
      targetPose(bolt,cue,sheet,target,axis);
      // A damped spring pulls on the body. Floor and bolt contacts are still
      // resolved by Box3D, including while a bolt follows a mesh vertex.
      delta.subVectors(target,pose.position).multiplyScalar(9).clampLength(0,23);
      force.copy(delta).sub(body.getLinearVelocity()).multiplyScalar(16);
      force.y += 4;
      body.applyForceToCenter(force.multiplyScalar(bolt.mass),true);
      rotation.setFromUnitVectors(UP,axis).multiply(bolt.roll);
      error.copy(pose.rotation).invert().premultiply(rotation);
      delta.set(error.x,error.y,error.z).multiplyScalar(error.w < 0 ? -19 : 19).clampLength(0,9);
      body.setAngularVelocity(delta);
    }
  });
  physics.onSync(() => {
    const beat = Math.floor(cue.beat);
    if (cue.march < .3 || beat === lastStrikeBeat || cue.beat-beat > .23) return;
    let strongest;
    for (const hit of physics.world.getContactEvents().hit) {
      if (hit.approachSpeed > 1.8 && (!strongest || hit.approachSpeed > strongest.approachSpeed)) strongest = hit;
    }
    if (strongest) {
      lastStrikeBeat = beat;
      const a = owners.get(strongest.shapeUserDataA) ?? 0, b = owners.get(strongest.shapeUserDataB) ?? 0;
      strikes++;
      onImpact({ speed:strongest.approachSpeed, point:strongest.point, pair:a+b });
    }
  });

  const study = {
    root,
    get finished() { return finished; },
    get state() {
      let meanHeight = 0, meanTilt = 0, meanRadius = 0;
      for (const {body} of bolts) {
        const pose = body.getTransform();
        meanHeight += pose.position.y - FLOOR;
        meanRadius += Math.hypot(pose.position.x,pose.position.z);
        meanTilt += Math.abs(axis.copy(UP).applyQuaternion(pose.rotation).y);
      }
      return { count:BOLT_COUNT, types:models.map(m=>m.id), colliders:owners.size, elapsed, strikes,
        meanHeight:meanHeight/BOLT_COUNT, meanTilt:meanTilt/BOLT_COUNT, meanRadius:meanRadius/BOLT_COUNT,
        cycle, movement:cue.mode, parked, finished };
    },
    configure(next) {
      ink.configure(next);
      floor.material.opacity = next.studio.shadowOpacity * .44;
      const {wireframe,opacity} = next.materials.body;
      for (const {strokes} of batches) strokes.visible = !wireframe && opacity > 0;
    },
    resize(width,height) { ink.resize(width,height); },
    step(dt, scoreCycle, audible) {
      cycle = scoreCycle;
      cue = audible ? movementAt(cycle) : flat;
      if (cue.mode === 'flat' && parked) { finished = cycle >= 51; return false; }
      if (dt <= 0) return false;
      elapsed += dt;
      parked = false;
      if (cue.mesh > 0) sheet.update(cue.beat,cue.swell);
      if (!physics.step(dt)) return false;
      quiet = cue.mode === 'flat' ? quiet + Math.min(dt,.1) : 0;
      if (quiet > 1.65) park();
      finished = cycle >= 51 && parked;
      updateInstances();
      return true;
    },
    dispose() {
      physics.dispose(); sheet.dispose(); root.removeFromParent(); ink.dispose();
      floor.geometry.dispose(); floor.material.dispose();
      for (const {solid,strokes,model} of batches) {
        solid.dispose(); strokes.dispose(); model.geometry.dispose(); model.linework.dispose();
      }
    },
  };
  study.configure(settings);
  return study;
}
