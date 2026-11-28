import assert from 'node:assert/strict';
import test from 'node:test';
import { Matrix4, Quaternion, Triangle, Vector2, Vector3 } from 'three';
import { createBoltPile } from '../src/bolt-pile.js';
import { createBoltModels } from '../src/bolt-models.js';
import { BOLT_COUNT, BOLT_STATE, FLOOR, SCENE_SCALE, applyStandingForce, transitionAmount } from '../src/bolt-choreography.js';
import { createNoodle } from '../src/noodle.js';
import { createPhysics, getPhysicsEngine, initPhysics, PHYSICS_STEP } from '../src/physics.js';
import { defaultSetup } from '../src/settings.js';
import { CHORUS_BARS, FLIGHT_END, FLIGHT_START, MARCH_END, MARCH_START, SCORE_CUES, SCORE_CPS, SPREAD_START, SPREAD_END } from '../src/score-cues.js';

function cast(pile) {
  return pile.root.children.filter(batch => batch.isInstancedMesh && batch.castShadow);
}

test('surface bindings stay on their original wireframe triangles from rest through bending', async () => {
  await initPhysics();
  const noodle = createNoodle();
  const { mesh } = noodle;
  try {
    assert.ok(mesh.visible && mesh.material.wireframe);
    mesh.geometry.computeBoundingBox();
    const {min,max} = mesh.geometry.boundingBox;
    assert.ok(Math.abs(min.y-FLOOR)<1e-5 && Math.abs(max.y-min.y-1.14)<1e-5);
    assert.ok(min.x<0 && max.x>0 && min.z<0 && max.z>0 && max.x-min.x>14.9 && max.x-min.x<16.1);
    const bindings = Array.from({length:BOLT_COUNT},(_,i)=>noodle.bindSurface((i+.5)/BOLT_COUNT,(i*.61803398875)%1));
    const surface = binding=>noodle.surfacePoint(binding);
    const rest = bindings.map(surface);
    assert.equal(new Set(rest.map(point=>point.toArray().join(','))).size,BOLT_COUNT);
    const {position,uv} = mesh.geometry.attributes;
    function checkFaces() {
      for (const [i,binding] of bindings.entries()) {
        const point = surface(binding);
        const {a,b,c} = binding;
        const triangle = new Triangle().setFromAttributeAndIndices(position,a,b,c);
        assert.ok(triangle.closestPointToPoint(point,new Vector3()).distanceTo(point)<1e-6);
        const coords = Triangle.getInterpolation(point,triangle.a,triangle.b,triangle.c,...[a,b,c].map(j=>new Vector2().fromBufferAttribute(uv,j)),new Vector2());
        assert.ok(Math.abs(coords.x-(i+.5)/BOLT_COUNT)<1e-6);
        assert.ok(Math.abs(coords.y-(i*.61803398875)%1)<1e-6);
      }
    }
    checkFaces();
    noodle.startChain();
    noodle.unlockFlight();
    for (let i=0;i<90;i++) noodle.step(PHYSICS_STEP,new Vector3(6,8,-3),2,2,1.2);
    checkFaces();
    assert.ok(rest.some((p,i)=>p.distanceTo(surface(bindings[i]))>5));

  } finally { noodle.dispose(); }
});

test('the pile transitions from Drop to Standing under forces at the light ends', async t => {
  await initPhysics();
  const settings = defaultSetup();
  const pile = createBoltPile(settings);
  try {
    const batches = cast(pile);
    const skin = pile.root.getObjectByName('Noodle');
    assert.ok(skin.visible && skin.material.wireframe);
    const noodleVertices = skin.geometry.attributes.position.array.slice();
    const noodleTransform = skin.matrix.clone();
    assert.equal(pile.state.emitted,1);
    assert.equal(batches.reduce((sum,b)=>sum+b.count,0),1);
    assert.ok(pile.root.children.every(o=>o===skin || o.isInstancedMesh),'the ground is a collider only');
    assert.equal(new Set(pile.state.types).size,10);
    assert.equal(pile.root.children.filter(o=>o.isInstancedMesh).length,20);
    const body = getPhysicsEngine().Body.prototype;
    const spy = t.mock.method(body,'applyForce');
    const tips = t.mock.method(body,'getWorldPoint');
    pile.step(1/120,0,false);
    const [{this:firstBolt, arguments:[pull,tip]}] = spy.mock.calls;
    assert.deepEqual(tip,tips.mock.calls[0].result);
    assert.equal(pull.y,0);
    const acceleration = Math.hypot(pull.x,pull.z)/firstBolt.getMass();
    assert.ok(acceleration>0 && acceleration<=3.2+1e-6);
    tips.mock.restore();
    spy.mock.restore();
    let previous = 1;
    for (let tick=1; tick<360; tick++) {
      pile.step(1/120,0,false);
      const visible = batches.reduce((sum,b)=>sum+b.count,0);
      assert.ok(visible>=previous && visible<=previous+1);
      if (tick===119) assert.ok(visible>80 && visible<110);
      previous = visible;
    }
    assert.equal(pile.state.movement,BOLT_STATE.DROP);
    assert.equal(pile.state.emitted,BOLT_COUNT);
    assert.equal(pile.state.dropTime,3);
    assert.ok(pile.state.meanRadius<5 && pile.state.meanHeight<2 && pile.state.colliders>BOLT_COUNT);
    const pose = new Matrix4();
    const spine = skin.geometry.parameters.path.getSpacedPoints(64);
    function distanceToNoodle() {
      let distance = 0;
      for (const batch of batches) for (let i=0; i<batch.count; i++) {
        batch.getMatrixAt(i,pose);
        distance += Math.min(...spine.map(point=>Math.hypot(point.x-pose.elements[12],point.z-pose.elements[14])));
      }
      return distance/BOLT_COUNT;
    }
    const dropDistance = distanceToNoodle();
    const rebuild = createBoltPile(settings);
    try {
      // The same seed and three seconds in coarser frames produce the same pile.
      for (let i=0;i<72;i++) rebuild.step(1/24,0,false);
      cast(rebuild).forEach((b,i)=>assert.deepEqual(b.instanceMatrix.array,batches[i].instanceMatrix.array));
    } finally { rebuild.dispose(); }

    const poseMutators = ['setTransform','setAngularVelocity','applyTorque'].map(method=>t.mock.method(body,method));
    for (const [cycle,audible] of [[0,false],[1.7,true],[10.8,true],[23.2,true],[44.2,true],[44.2,false]]) {
      for (let frame=0; frame<180; frame++) pile.step(PHYSICS_STEP,cycle,audible);
      const calls = [], apply = body.applyForce;
      const sample = t.mock.method(body,'applyForce',function (force,point,wake) {
        calls.push({bolt:this,force:new Vector3().copy(force),point});
        return apply.call(this,force,point,wake);
      });
      pile.step(PHYSICS_STEP,cycle,audible);
      const state = pile.state;
      assert.equal(calls.length,2*BOLT_COUNT);
      for (let i=0;i<BOLT_COUNT;i++) {
        const {force:lift,point:lightEnd,bolt} = calls[i];
        const tow = calls[i+BOLT_COUNT];
        assert.equal(lift.x,0);
        assert.equal(lift.z,0);
        assert.ok(lift.y>0 && lift.y<bolt.getMass()*state.gravity);
        assert.equal(tow.bolt,bolt);
        assert.deepEqual(tow.point,lightEnd);
        const remainingWeight = bolt.getMass()*state.gravity-lift.y;
        assert.ok(Math.abs(tow.force.y)<=remainingWeight+1e-5);
      }
      sample.mock.restore();
      assert.equal(state.movement,BOLT_STATE.STANDING);
      assert.ok(state.meanHeight>0 && state.meanHeight<3);
    }
    for (const mutator of poseMutators) {
      assert.ok(mutator.mock.calls.every(call=>call.this.getType()!=='dynamic'));
      mutator.mock.restore();
    }
    assert.deepEqual(skin.geometry.attributes.position.array,noodleVertices);
    assert.deepEqual(skin.matrix,noodleTransform);

    let standing = 0, standingStuds = 0;
    for (const batch of batches) {
      const sign = batch.name==='set-screw' ? 1 : -1;
      for (let i=0; i<batch.count; i++) {
        batch.getMatrixAt(i,pose);
        if (sign*pose.elements[5]>.90) {
          standing++;
          if (batch.name==='stud') standingStuds++;
        }
      }
    }
    assert.ok(standing/BOLT_COUNT>.85,`${standing} of ${BOLT_COUNT} tilted within 26° of vertical`);
    assert.ok(standingStuds>=17,`${standingStuds} studs standing`);
    assert.ok(distanceToNoodle() < dropDistance*.8,'the pile gathers along the noodle');

    pile.step(PHYSICS_STEP,51,false);
    assert.ok(pile.finished);
  } finally { pile.dispose(); }
});

test('each bolt rises from its chosen end while the opposite end stays supported', async () => {
  assert.equal(transitionAmount(.5,1),.5);
  assert.equal(transitionAmount(1,1),1);
  await initPhysics();
  const gravity = 10, physics = createPhysics({gravity,friction:.68}), models = createBoltModels();
  physics.addBody({body:{type:'static',position:{x:0,y:FLOOR-.5,z:0}},
    shapes:[{type:'box',halfExtents:{x:40,y:.5,z:10}}]});
  const rotation = new Quaternion().setFromAxisAngle(new Vector3(0,0,1),Math.PI/2);
  const bolts = models.map((model,i) => {
    const {body} = physics.addBody({shapes:model.colliders,body:{
      position:{x:i*5-25,y:FLOOR+model.radius+.02,z:0},rotation,linearDamping:.38,angularDamping:.78,
    }});
    const end = model.localForcePoint;
    assert.equal(end.y,model.id==='set-screw' ? model.high : model.low);
    return {body,model,weight:body.getMass()*gravity};
  });
  let time = 0;
  physics.onBeforeStep(dt => {
    time += dt;
    if (time <= 3) return;
    const amount = transitionAmount(time-3,1);
    for (const {body,model,weight} of bolts) {
      const localPoint = model.localForcePoint;
      applyStandingForce(body,body.getWorldPoint(localPoint),weight,amount,.94);
    }
  });
  const vertex = new Vector3(), axis = new Vector3();
  try {
    for (let frame=0; frame<900; frame++) {
      physics.step(PHYSICS_STEP);
      if (time<=3 || frame%6!==0) continue;
      for (const {body,model} of bolts) {
        const pose = body.getTransform(), end = model.localForcePoint;
        let gap = Infinity;
        for (const shape of model.colliders) for (const point of shape.points) {
          if (time>12 && point.y*end.y>0) continue;
          const y = vertex.copy(point).applyQuaternion(rotation.copy(pose.rotation)).y + pose.position.y;
          gap = Math.min(gap,y-FLOOR);
        }
        assert.ok(gap<.025,`${model.id} lost floor contact at ${time.toFixed(2)}s (gap ${gap})`);
        if (time>12) {
          assert.ok(gap>-.005,model.id+' penetrated the floor at rest');
          const slope = axis.set(0,Math.sign(end.y),0).applyQuaternion(rotation).y;
          assert.ok(slope>.97,model.id+' resting incline');
        }
      }
    }
  } finally {
    physics.dispose();
    for (const model of models) { model.geometry.dispose(); model.linework.dispose(); }
  }
});

test('seeking reconstructs Drop and Standing from the seed at their score cues', async () => {
  await initPhysics();
  const settings = defaultSetup();
  const drop = createBoltPile(settings);
  const standing = createBoltPile(settings);
  const [opening, lift] = SCORE_CUES;
  try {
    for (const _ of drop.sampleAt(opening.cycle+1.5*SCORE_CPS)) { /* replay the drop */ }
    assert.equal(drop.movement,BOLT_STATE.DROP);
    assert.equal(drop.state.dropTime,1.5);
    assert.ok(drop.state.emitted>120 && drop.state.emitted<170);
    for (const _ of standing.sampleAt(lift.cycle)) { /* replay through the cue */ }
    assert.equal(standing.movement,BOLT_STATE.STANDING);
    assert.equal(standing.state.emitted,BOLT_COUNT);
    assert.equal(standing.state.cycle,lift.cycle);
    standing.step(PHYSICS_STEP,CHORUS_BARS,false);
    assert.ok(standing.finished);
  } finally {
    drop.dispose();
    standing.dispose();
  }
});

test('cue buttons tween the live pile at the current bar, including during the release', async () => {
  await initPhysics();
  const setup = defaultSetup(), pile = createBoltPile(setup);
  const cue = state => SCORE_CUES.find(entry=>entry.state === state);
  const fly = cue(BOLT_STATE.ROLLERCOASTER);
  try {
    pile.step(PHYSICS_STEP,.01,true);
    const before = pile.state;
    pile.selectCue(fly);
    assert.equal(pile.activeCue,fly);
    assert.equal(pile.state.cycle,before.cycle);
    assert.equal(pile.state.elapsed,before.elapsed);
    assert.equal(pile.state.emitted,before.emitted);
    pile.step(PHYSICS_STEP,.02,true);
    assert.ok(pile.state.gravity<setup.physics.dropGravity && pile.state.gravity>setup.physics.flightGravity);
    for (let i=0;i<180;i++) pile.step(PHYSICS_STEP,.4,true);
    assert.equal(pile.state.emitted,BOLT_COUNT);
    assert.ok(pile.shot.mounted);
    assert.equal(pile.state.gravity,setup.physics.flightGravity);
    const beforeDrop = pile.state;
    pile.selectCue(cue(BOLT_STATE.DROP));
    assert.equal(pile.state.emitted,BOLT_COUNT);
    assert.equal(pile.state.gravity,beforeDrop.gravity);
    assert.equal(pile.state.meanHeight,beforeDrop.meanHeight);
    for (let i=0;i<70;i++) pile.step(PHYSICS_STEP,.5,true);
    assert.equal(pile.state.gravity,setup.physics.dropGravity);
    assert.ok(!pile.shot.mounted);
    pile.step(PHYSICS_STEP,1,true);
    assert.equal(pile.activeCue,cue(BOLT_STATE.STANDING));
  } finally { pile.dispose(); }
});

test('marching drives the Tangle joints and pulls standing bolts along the deforming noodle', async t => {
  await initPhysics();
  const joints = t.mock.method(getPhysicsEngine().World.prototype,'createSphericalJoint');
  const settings = defaultSetup();
  const pile = createBoltPile(settings);
  const noodle = pile.root.getObjectByName('Noodle');
  const matrix = new Matrix4();
  const {attributes:{position},parameters:{radialSegments,tubularSegments,path}} = noodle.geometry;
  function ringCenter(i) {
    const start = i*(radialSegments+1);
    const opposite = start+radialSegments/2;
    return new Vector3().fromBufferAttribute(position,start)
      .add(new Vector3().fromBufferAttribute(position,opposite)).multiplyScalar(.5);
  }
  function boltPositions() {
    const positions = [];
    for (const batch of cast(pile)) for (let i=0; i<batch.count; i++) {
      batch.getMatrixAt(i,matrix);
      positions.push(new Vector3().setFromMatrixPosition(matrix));
    }
    return positions;
  }
  function ringExtent(i,horizontal) {
    const center = ringCenter(i);
    const offsets = Array.from({length:radialSegments},(_,j)=>
      new Vector3().fromBufferAttribute(position,i*(radialSegments+1)+j).sub(center));
    return Math.max(...offsets.map(p=>horizontal ? Math.hypot(p.x,p.z) : Math.abs(p.y)));
  }
  const restWidth = ringExtent(0,true), restHeight = ringExtent(0,false);
  try {
    for (const _ of pile.sampleAt(MARCH_START+1)) { /* replay the first bar of the march */ }
    assert.equal(pile.movement,BOLT_STATE.MARCHING);
    assert.equal(joints.mock.callCount(),tubularSegments);
    pile.configurePhysics({...settings.physics,marchGravity:7});
    assert.equal(pile.state.gravity,7);
    pile.configurePhysics(settings.physics);
    const head = ringCenter(tubularSegments), tail = ringCenter(0);
    const restHead = path.getPointAt(1), restTail = path.getPointAt(0);
    assert.ok(head.distanceTo(restHead)>2);
    const scale = ringExtent(0,true)/restWidth;
    assert.ok(Math.abs(scale-5)<.03);
    assert.ok(head.clone().sub(tail).divideScalar(scale).distanceTo(restHead.clone().sub(restTail))>1,
      'the bones change shape instead of translating as a unit');
    assert.ok(Math.abs(head.y-ringExtent(tubularSegments,false)-FLOOR)<1e-5);
    const before = boltPositions();
    const markerCycle = MARCH_START+1;
    // With audio muted, the selected cue can still run on the physics clock.
    for (let i=0; i<270; i++) pile.step(PHYSICS_STEP,markerCycle,false);
    assert.ok(ringCenter(tubularSegments).distanceTo(head)>1);
    assert.ok(Math.abs(ringExtent(0,true)/restWidth-8)<1e-5);
    assert.ok(Math.abs(ringExtent(0,false)/restHeight-4*.45)<1e-5);
    const traveled = boltPositions().filter((p,i)=>p.distanceTo(before[i])>4);
    assert.ok(traveled.length>BOLT_COUNT*.65,'most bolts travel several body lengths during the turn');
    let upright = 0;
    for (const batch of cast(pile)) for (let i=0;i<batch.count;i++) {
      batch.getMatrixAt(i,matrix);
      if (Math.abs(matrix.elements[5])>Math.SQRT1_2) upright++;
    }
    assert.ok(upright>BOLT_COUNT/2,'most bolts stay more upright than horizontal during the turn');

    const linkLengths = () => Array.from({length:tubularSegments},(_,i)=>ringCenter(i).distanceTo(ringCenter(i+1)));
    const shortened = linkLengths();
    pile.configurePhysics({...settings.physics,marchBoneLength:100});
    pile.step(PHYSICS_STEP,markerCycle,false);
    linkLengths().forEach((full,i)=>assert.ok(Math.abs(shortened[i]/full-.33)<.015));
    assert.ok(Math.abs(ringExtent(0,true)/restWidth-8)<1e-5);
    pile.configurePhysics(settings.physics);

    for (let i=0; i<900; i++) pile.step(PHYSICS_STEP,MARCH_END,false);
    assert.equal(pile.movement,BOLT_STATE.STANDING);
    assert.ok(ringExtent(0,true)/restWidth<1.1);
    const pileCenter = boltPositions().reduce((sum,p)=>sum.add(p),new Vector3()).divideScalar(BOLT_COUNT);
    const noodleCenter = new Vector3();
    for (let i=0;i<tubularSegments;i++) noodleCenter.add(ringCenter(i).lerp(ringCenter(i+1),.5));
    noodleCenter.divideScalar(tubularSegments);
    assert.ok(Math.hypot(pileCenter.x-noodleCenter.x,pileCenter.z-noodleCenter.z)<3,
      'the settled bolts gather around their distributed targets');
    assert.ok(pile.state.meanHeight<3);
  } finally { pile.dispose(); }
});

test('Rollercoaster lifts the chain and bolts, carries the physical camera, and hands back the saved view', async t => {
  await initPhysics();
  const spheres = t.mock.method(getPhysicsEngine().Body.prototype,'createSphere');
  const links = t.mock.method(getPhysicsEngine().Body.prototype,'createCapsule');
  const setup = defaultSetup(), pile = createBoltPile(setup);
  const lens = spheres.mock.calls.find(call=>call.arguments[0].radius===1.45).this;
  const home = pile.shot.position.clone();
  try {
    for (const _ of pile.sampleAt(FLIGHT_START+1.5)) { /* seek into the winding climb */ }
    assert.equal(pile.movement,BOLT_STATE.ROLLERCOASTER);
    assert.ok(pile.state.meanHeight>4 && pile.shot.mounted);
    assert.equal(pile.state.gravity,setup.physics.flightGravity);
    pile.configurePhysics({...setup.physics,flightGravity:0});
    assert.equal(pile.state.gravity,0);
    assert.ok(pile.state.meanTipDistance<1,'the moving light ends stay close to their assigned stations');
    const pos = pile.root.getObjectByName('Noodle').geometry.attributes.position;
    const heights = Array.from({length:23},(_,i)=>(pos.getY(i*7)+pos.getY(i*7+3))/2);
    assert.ok(Math.max(...heights)-Math.min(...heights)>5);
    assert.ok(pile.shot.position.distanceTo(home)>2);
    assert.ok(new Vector3().copy(lens.getPosition()).multiplyScalar(SCENE_SCALE).distanceTo(pile.shot.position)<.01);
    let cycle = FLIGHT_START+1.5;
    function fly(seconds) {
      for (let i=0;i<seconds*60;i++) {
        cycle += PHYSICS_STEP*SCORE_CPS;
        pile.step(PHYSICS_STEP,cycle,true);
      }
    }
    function endSpan() {
      const ring = i => new Vector3().fromBufferAttribute(pos,i*7)
        .lerp(new Vector3().fromBufferAttribute(pos,i*7+3),.5);
      return ring(22).distanceTo(ring(0));
    }
    const crossSection = () => new Vector3().fromBufferAttribute(pos,0)
      .distanceTo(new Vector3().fromBufferAttribute(pos,3));
    const width = () => new Vector3().fromBufferAttribute(pos,1)
      .distanceTo(new Vector3().fromBufferAttribute(pos,5));
    function spineLength() {
      const ringCenter = i => new Vector3().fromBufferAttribute(pos,7*i)
        .lerp(new Vector3().fromBufferAttribute(pos,7*i+3),.5);
      let length = 0;
      for (let i=1;i<=22;i++) length += ringCenter(i).distanceTo(ringCenter(i-1));
      return length;
    }
    const flightDiameter = crossSection(), flightWidth = width(), woundSpan = endSpan();
    pile.configureMotion({...setup.motion,coilTurns:0});
    fly(3);
    assert.ok(endSpan()>woundSpan*1.4,'the running chain opens when its turns slider goes to zero');
    pile.configurePhysics({...setup.physics,flightStiffness:0});
    fly(1);
    const detached = pile.state.meanTipDistance;
    pile.configurePhysics(setup.physics);
    fly(2);
    assert.ok(pile.state.meanTipDistance<detached*.5,'re-engaging the point springs captures the moving tips');
    pile.configure({...setup,motion:{...setup.motion,transitionSeconds:2}});
    for (let i=0;i<60;i++) pile.step(PHYSICS_STEP,FLIGHT_END,true);
    assert.equal(pile.movement,BOLT_STATE.STANDING);
    assert.ok(pile.shot.mounted);
    for (let i=0;i<=60;i++) pile.step(PHYSICS_STEP,FLIGHT_END,true);
    assert.ok(!pile.shot.mounted);
    assert.ok(pile.shot.position.distanceTo(home)<1e-7);

    pile.configure({...setup,physics:{...setup.physics,spreadGravity:.5}});
    cycle = SPREAD_START;
    fly(7);
    assert.equal(pile.movement,BOLT_STATE.SPREAD);
    assert.equal(pile.state.gravity,.5);
    assert.ok(pile.shot.mounted);
    assert.ok(Math.abs(crossSection()/flightDiameter-18)<1e-5);
    assert.ok(Math.abs(width()/flightWidth-18)<1e-4);
    const joints = links.mock.calls.map(call=>new Vector3().copy(call.this.getPosition()));
    const solvedLength = joints.slice(1).reduce((sum,p,i)=>sum+p.distanceTo(joints[i]),0);
    assert.ok(Math.abs(spineLength()/solvedLength-2*2.15)<1e-4,'Spread holds twice the flight link scale');
    const held = pos.array.slice();
    const boltPoses = cast(pile)[0].instanceMatrix.array.slice();
    fly(.5);
    assert.deepEqual(pos.array,held,'the expanded noodle holds its pose');
    assert.notDeepEqual(cast(pile)[0].instanceMatrix.array,boltPoses,'bolt physics continues in Spread');
    for (let i=0;i<pos.count;i++) assert.ok(pos.getY(i)>=FLOOR-1e-5);
    assert.ok(pile.state.meanTipDistance<1);
    assert.ok(new Vector3().copy(lens.getPosition()).multiplyScalar(SCENE_SCALE).distanceTo(pile.shot.position)<.01);
    cycle = SPREAD_END;
    fly(2);
    assert.equal(pile.movement,BOLT_STATE.STANDING);
    assert.ok(!pile.shot.mounted);
  } finally { pile.dispose(); }
});

test('physics controls update released bolts and apply to later releases', async t => {
  await initPhysics();
  const settings = defaultSetup();
  const engine = getPhysicsEngine();
  const birthX = new Map();
  const getMass = engine.Body.prototype.getMass;
  const masses = t.mock.method(engine.Body.prototype,'getMass',function () {
    if (!birthX.has(this)) birthX.set(this,this.getPosition().x);
    return getMass.call(this);
  });
  const boxes = t.mock.method(engine.Body.prototype,'createBox');
  const hulls = t.mock.method(engine.Body.prototype,'createHull');
  const pile = createBoltPile(settings);
  const bounce = t.mock.method(engine.Shape.prototype,'setRestitution');
  const pulls = [];
  const applyForce = engine.Body.prototype.applyForce;
  const force = t.mock.method(engine.Body.prototype,'applyForce',function (pull,point,wake) {
    pulls.push({body:this,value:new Vector3().copy(pull)});
    return applyForce.call(this,pull,point,wake);
  });
  try {
    pile.step(1/120,0,false);
    const basePull = pulls[0].value.length();
    const first = masses.mock.calls[0].this;
    const ground = boxes.mock.calls[0].result;
    const firstHull = hulls.mock.calls[0].result;
    const edited = { ...settings.physics, dropGravity:25, gravity:14, boltFriction:.3,
      groundFriction:.9, linearDamping:1.4, angularDamping:2, restitution:.5, standingLift:0, noodlePull:0 };
    const originalVelocity = first.getLinearVelocity();
    pile.configurePhysics(edited);
    assert.equal(pile.state.gravity,25);
    assert.deepEqual(first.getLinearVelocity(),originalVelocity);
    assert.ok(Math.abs(first.getLinearDamping()-1.4)<1e-6);
    assert.equal(first.getAngularDamping(),2);
    assert.ok(Math.abs(firstHull.getFriction()-.3)<1e-6);
    assert.ok(Math.abs(ground.getFriction()-.9)<1e-6);
    assert.ok(bounce.mock.calls.some(call=>call.arguments[0]===.5));
    force.mock.resetCalls();
    pulls.length = 0;
    pile.step(1/120,0,false);
    assert.equal(force.mock.callCount(),0);
    pile.configurePhysics({...edited,noodlePull:2.5});
    pile.step(1/120,0,false);
    assert.ok(Math.abs(pulls[0].value.length()-2.5*basePull)<1e-3);
    pile.configurePhysics(edited);
    force.mock.resetCalls();
    for (let i=3; i<360; i++) pile.step(1/120,0,false);
    const last = masses.mock.calls.at(-1).this;
    assert.ok(Math.abs(last.getLinearDamping()-1.4)<1e-6);
    assert.equal(last.getAngularDamping(),2);
    assert.ok(Math.abs(hulls.mock.calls.at(-1).result.getFriction()-.3)<1e-6);
    pile.step(PHYSICS_STEP,1,true);
    assert.ok(pile.state.gravity<25 && pile.state.gravity>14);
    for (let i=1;i<60;i++) pile.step(PHYSICS_STEP,1,true);
    assert.equal(pile.state.gravity,14);
    assert.ok(Math.abs(ground.getFriction()-.9)<1e-6);
    assert.equal(force.mock.callCount(),0);

    const flat = new Quaternion().setFromAxisAngle(new Vector3(1,0,0),Math.PI/2);
    first.setTransform({x:15,y:FLOOR+.5,z:0},flat);
    first.setLinearVelocity({x:0,y:0,z:0});
    first.setAngularVelocity({x:0,y:0,z:0});
    const push = () => {
      const start = first.getPosition().x;
      for (let i=0; i<60; i++) {
        first.applyForceToCenter({x:2*first.getMass(),y:0,z:0},true);
        pile.step(PHYSICS_STEP,1,true);
      }
      return first.getPosition().x-start;
    };
    for (let i=0; i<60; i++) pile.step(PHYSICS_STEP,1,true);
    assert.ok(Math.abs(push())<.05);
    pile.configurePhysics({...edited,groundFriction:0});
    assert.ok(Math.abs(firstHull.getFriction()-.3)<1e-6);
    assert.ok(push()>.5,'the existing ground contact uses the new friction');

    pile.configurePhysics({...edited,groundSize:240});
    assert.equal(pile.state.groundSize,240);
    assert.equal(pile.state.emitted,BOLT_COUNT);
    assert.equal(boxes.mock.calls.at(-1).arguments[0].halfExtents.x,120);
    first.setTransform({x:115,y:FLOOR+.5,z:0},flat);
    first.setLinearVelocity({x:0,y:0,z:0});
    first.setAngularVelocity({x:0,y:0,z:0});
    for (let i=0; i<60; i++) pile.step(PHYSICS_STEP,1,true);
    assert.ok(first.getPosition().y>FLOOR,'the widened floor supports a bolt beyond the old edge');

    pile.configurePhysics({...edited,groundSize:8});
    first.setTransform({x:240,y:FLOOR+3,z:-130},flat);
    first.setLinearVelocity({x:24,y:-4,z:0});
    for (let i=0;i<120;i++) pile.step(PHYSICS_STEP,1,true);
    assert.ok(first.getPosition().y>FLOOR,'a moving bolt still lands beyond the configured floor width');

    const ordered = [...birthX.keys()].sort((a,b)=>birthX.get(a)-birthX.get(b));
    const oppositeEnds = [ordered[0],ordered.at(-1)];
    for (const [i,body] of oppositeEnds.entries()) {
      body.setTransform({x:0,y:5+i*6,z:0},new Quaternion());
      body.setLinearVelocity({x:0,y:0,z:0});
      body.setAngularVelocity({x:0,y:0,z:0});
    }
    pulls.length = 0;
    pile.configurePhysics({...edited,groundSize:240,noodlePull:1});
    pile.step(PHYSICS_STEP,1,true);
    const [firstPull,lastPull] = oppositeEnds.map(body=>pulls.find(p=>p.body===body).value);
    assert.ok(firstPull.clone().normalize().distanceTo(lastPull.clone().normalize())>.1,
      'bolts at the same horizontal position pull toward different targets');
  } finally { pile.dispose(); }
});
