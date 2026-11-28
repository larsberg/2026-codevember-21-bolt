import { CatmullRomCurve3, DynamicDrawUsage, Group, InstancedMesh, MathUtils, Matrix4, Quaternion, Vector3, Vector4 } from 'three';
import { createBoltInk } from './bolt-ink.js';
import { createBoltModels } from './bolt-models.js';
import { BOLT_COUNT, BOLT_STATE, DROP_DURATION, FLOOR, SCENE_SCALE, applyStandingForce, makePlaces, marchSteps, transitionAmount } from './bolt-choreography.js';
import { createNoodleCamera } from './noodle-camera.js';
import { createNoodle } from './noodle.js';
import { createPhysics, PHYSICS_STEP } from './physics.js';
import { randomSource } from './random.js';
import { BEATS_PER_BAR, CHORUS_BARS, cueAt, FLIGHT_END, FLIGHT_START, MARCH_END, MARCH_START, SCORE_CPS, SCORE_CUES, SPREAD_END, SPREAD_START } from './score-cues.js';

const UP = new Vector3(0,1,0), ONE = new Vector3(1,1,1);

const DROP_HZ = 120, DROP_TICKS = DROP_DURATION*DROP_HZ;
const STANDING_SETTLE_TIME = 20;
const PILE_RADIUS = 4;
const NOODLE_DAMPING = .6;
const MAX_NOODLE_ACCELERATION = 3.2;
const MARCH_BEATS = (MARCH_END-MARCH_START)*BEATS_PER_BAR;
const marchRoute = new CatmullRomCurve3([
  [0,0], [5,-1.75], [-7,-2.9], [-21,-1], [-23,.95],
  [-11,1.6], [8,.2], [-4,-2.4], [-16,-.45],
].map(([x,z]) => new Vector3(x,0,z)));

// One two-bar flight phrase. The crossing passes are at different heights.
const flightRoute = new CatmullRomCurve3([
  [0,0,0], [4,2,-3], [5,6,-6], [1,9,-5], [-3,7,-2],
  [-5,4,2], [-2,2,5], [2,3,5], [3,5,2], [0,2,1],
].map(([x,y,z])=>new Vector3(x,y,z)),true);
const flightPhrases = {
  [BOLT_STATE.ROLLERCOASTER]: {start:FLIGHT_START, beats:(FLIGHT_END-FLIGHT_START)*BEATS_PER_BAR},
  [BOLT_STATE.SPREAD]: {start:SPREAD_START, beats:(SPREAD_END-SPREAD_START)*BEATS_PER_BAR},
};
const FLIGHT_SCALE = 2.15;

export function createBoltPile(settings) {
  const root = new Group();
  root.name = 'Bolt chorus';
  root.scale.setScalar(SCENE_SCALE);
  const ink = createBoltInk(), models = createBoltModels();
  const noodle = createNoodle();
  root.add(noodle.mesh);
  let properties = settings.physics;
  let gravity = properties.dropGravity;
  const physics = createPhysics({ gravity, friction:properties.boltFriction });
  function createGround(halfWidth,groundFriction) {
    return physics.addBody({
      body: {type:'static',position:{x:0,y:FLOOR-.5,z:0}},
      shapes: [{type:'box',halfExtents:{x:halfWidth,y:.5,z:halfWidth},friction:groundFriction}],
    });
  }
  let groundHalfWidth = properties.groundSize/2;
  let ground = createGround(groundHalfWidth,properties.groundFriction);
  function resizeGround(halfWidth,friction) {
    const previous = ground;
    ground = createGround(halfWidth,friction);
    groundHalfWidth = halfWidth;
    physics.removeBody(previous);
  }
  const shot = createNoodleCamera(physics,noodle,settings.camera);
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
    solid.count = strokes.count = 0;
    solid.castShadow = solid.receiveShadow = true;
    solid.layers.enable(1);
    solid.frustumCulled = strokes.frustumCulled = false;
    strokes.renderOrder = 2;
    root.add(solid,strokes);
    return { model,solid,strokes };
  });

  const bolts = [];
  let colliderCount = 0;
  const axis = new Vector3();
  const rotation = new Quaternion(), matrix = new Matrix4();
  const places = makePlaces(random);
  for (const [i,place] of places.entries()) {
    const batch = batches[i%batches.length];
    const position = new Vector3(place.x,FLOOR+place.height,place.z);
    const tiltAxis = new Vector3(Math.cos(place.heading),0,Math.sin(place.heading));
    const birthRotation = new Quaternion().setFromAxisAngle(tiltAxis,place.tilt);
    bolts.push({ place,batch,position,birthRotation,index:Math.floor(i/models.length) });
  }
  // Keep nearby releases on nearby sections of the tube.
  const orderedBolts = [...bolts].sort((a,b)=>a.place.x-b.place.x);
  for (const [i,bolt] of orderedBolts.entries()) {
    bolt.surface = noodle.bindSurface((i+.5)/BOLT_COUNT,random());
    bolt.target = noodle.surfacePoint(bolt.surface);
    bolt.targetVelocity = new Vector3();
  }

  let emitted = 0, dropTicks = 0;
  let transitionProgress = 1;
  // Drop, Marching, Rollercoaster and Spread weights. Standing is the remaining weight.
  const weights = new Vector4(1,0,0,0), fromWeights = weights.clone(), toWeights = weights.clone();
  let flightBeat = 0;
  let scoreCue = SCORE_CUES[0], manualCue;
  const flight = {phase:0,turns:0,direction:new Vector3(),motion:settings.motion,weight:0};
  const takeoff = new Vector3(), flightOffset = new Vector3();
  let marchBeat = 0, marchTravel = 0, marchScale = 1, chainStarted = false;
  const headHome = noodle.spinePoint(1), headTarget = headHome.clone();
  const turn = new Vector3();
  let state = BOLT_STATE.DROP, finished = false, elapsed = 0, cycle = 0, scoreClockRunning = false;
  function release(bolt) {
    const {position,birthRotation,batch} = bolt;
    const {linearDamping,angularDamping,restitution} = properties;
    bolt.entry = physics.addBody({
      shapes:batch.model.colliders.map(shape=>({...shape,restitution})),
      body:{position,rotation:birthRotation,linearDamping,angularDamping},
    });
    const {body,shapes} = bolt.entry;
    bolt.body = body;
    bolt.mass = body.getMass();
    colliderCount += shapes.length;
    batch.solid.count++;
    batch.strokes.count = batch.solid.count;
  }
  function updateInstances() {
    for (let i=0; i<emitted; i++) {
      const bolt = bolts[i], pose = bolt.body.getTransform();
      matrix.compose(pose.position,rotation.copy(pose.rotation).normalize(),ONE);
      bolt.batch.solid.setMatrixAt(bolt.index,matrix);
    }
    for (const {solid} of batches) solid.instanceMatrix.needsUpdate = true;
  }

  function stateGravity() {
    return weights.x*properties.dropGravity+weights.y*properties.marchGravity+weights.z*properties.flightGravity
      +weights.w*properties.spreadGravity+(1-weights.x-weights.y-weights.z-weights.w)*properties.gravity;
  }

  function setGravity() {
    gravity = stateGravity();
    physics.configure({gravity,friction:properties.boltFriction});
  }

  function refreshContacts(body) {
    // Box3D mixes material coefficients when a contact is created.
    const linear = body.getLinearVelocity(), angular = body.getAngularVelocity();
    body.setEnabled(false);
    body.setEnabled(true);
    body.setLinearVelocity(linear);
    body.setAngularVelocity(angular);
  }

  function configurePhysics(next) {
    const previous = properties;
    const groundSizeChanged = next.groundSize !== previous.groundSize;
    if (groundSizeChanged) resizeGround(next.groundSize/2,next.groundFriction);
    properties = next;
    const boltFrictionChanged = next.boltFriction !== previous.boltFriction;
    const groundFrictionChanged = next.groundFriction !== previous.groundFriction;
    ground.shapeOptions[0].friction = next.groundFriction;
    if (groundSizeChanged || boltFrictionChanged || groundFrictionChanged ||
      stateGravity() !== gravity) {
      setGravity();
    }
    if (groundFrictionChanged && !groundSizeChanged && !boltFrictionChanged) refreshContacts(ground.body);
    const linearChanged = next.linearDamping !== previous.linearDamping;
    const angularChanged = next.angularDamping !== previous.angularDamping;
    const bounceChanged = next.restitution !== previous.restitution;
    if (!linearChanged && !angularChanged && !bounceChanged && !boltFrictionChanged) return;
    for (let i=0; i<emitted; i++) {
      const {body,shapes} = bolts[i].entry;
      if (linearChanged) body.setLinearDamping(next.linearDamping);
      if (angularChanged) body.setAngularDamping(next.angularDamping);
      if (bounceChanged) for (const shape of shapes) shape.setRestitution(next.restitution);
      if (boltFrictionChanged || bounceChanged) refreshContacts(body);
    }
  }

  function enter(next, restart = false) {
    if (next === state && !restart) return;
    if (flightPhrases[state]) {
      headTarget.y = headHome.y;
    }
    state = next;
    fromWeights.copy(weights);
    toWeights.set(Number(next===BOLT_STATE.DROP),Number(next===BOLT_STATE.MARCHING),Number(next===BOLT_STATE.ROLLERCOASTER),Number(next===BOLT_STATE.SPREAD));
    transitionProgress = 0;
    if (next === BOLT_STATE.MARCHING || flightPhrases[next]) {
      noodle.startChain();
      chainStarted = true;
    }
    if (next === BOLT_STATE.MARCHING) {
      marchBeat = marchTravel = 0;
      marchScale = 1;
      turn.set(0,0,0);
    }
    if (flightPhrases[next]) {
      flightBeat = 0;
      flight.phase = 0;
      noodle.spinePoint(1,takeoff);
      noodle.unlockFlight();
    }
  }

  function nextBeat(current,start,total,dt) {
    const beatStep = dt*SCORE_CPS*BEATS_PER_BAR;
    const scoreBeat = (cycle-start)*BEATS_PER_BAR;
    const next = scoreClockRunning && !manualCue ? Math.min(scoreBeat,current+2*beatStep) : current+beatStep;
    return Math.min(total,Math.max(current,next));
  }

  function advanceNoodle(dt) {
    const cue = cueAt(cycle);
    if (cue !== scoreCue) {
      scoreCue = cue;
      manualCue = undefined;
      enter(cue.state,true);
    }
    if ((!manualCue && state===BOLT_STATE.DROP && !scoreClockRunning) ||
        (state===BOLT_STATE.MARCHING && marchBeat>=MARCH_BEATS) ||
        (state===BOLT_STATE.ROLLERCOASTER && flightBeat>=flightPhrases[state].beats)) {
      enter(BOLT_STATE.STANDING);
    }
    transitionProgress = Math.min(1,transitionProgress+dt/flight.motion.transitionSeconds);
    weights.lerpVectors(fromWeights,toWeights,transitionAmount(transitionProgress,1));
    const blendedGravity = stateGravity();
    if (blendedGravity !== gravity) {
      gravity = blendedGravity;
      physics.world.setGravity({x:0,y:-gravity,z:0});
    }
    const air = weights.z+weights.w;
    const flightPhrase = flightPhrases[state];
    const holdPose = state===BOLT_STATE.SPREAD && transitionProgress===1;
    if (state === BOLT_STATE.MARCHING) {
      const previousTurnX = turn.x;
      marchBeat = nextBeat(marchBeat,MARCH_START,MARCH_BEATS,dt);
      const bar = Math.floor(marchBeat/BEATS_PER_BAR);
      const beatInBar = marchBeat%BEATS_PER_BAR;
      // The first three bass figures have three attacks and a beat of rest.
      // The fourth bar carries its tremolo through to the downbeat.
      const activeBeats = bar < 3 ? 3 : BEATS_PER_BAR;
      const phrase = bar + Math.min(1,marchSteps(beatInBar)/activeBeats);
      marchRoute.getPoint(phrase*BEATS_PER_BAR/MARCH_BEATS,turn);
      marchScale = 1+3*MathUtils.smoothstep(marchBeat,0,8);
      marchTravel += (turn.x-previousTurnX)*properties.marchStride;
      const edge = properties.groundSize/2-1;
      headTarget.x = Math.max(-edge,Math.min(edge,headHome.x+marchTravel));
      headTarget.z = Math.max(-edge,Math.min(edge,headHome.z+turn.z*properties.marchSway));
    } else if (flightPhrase && !holdPose) {
      const winding = state===BOLT_STATE.SPREAD ? flight.motion.spreadWinding/100 : 1;
      const previousBeat = flightBeat;
      flightBeat = nextBeat(flightBeat,flightPhrase.start,flightPhrase.beats,dt);
      flight.phase += (flightBeat-previousBeat)/BEATS_PER_BAR*2*Math.PI*flight.motion.coilRate*winding;
      // Wind on the first bar of each pair and open the spacing on the answer.
      flight.turns = flight.motion.coilTurns*winding*(.82-.18*Math.cos(Math.PI*flightBeat/BEATS_PER_BAR));
      const lap = flightBeat/16;
      flightRoute.getPointAt(lap%1,flightOffset);
      flightRoute.getTangentAt(lap%1,flight.direction);
      // Each crossing gains altitude on the ascent and unwinds into the landing.
      const launch = MathUtils.smoothstep(flightBeat,0,2);
      const landing = 1-MathUtils.smoothstep(flightBeat,flightPhrase.beats-3,flightPhrase.beats);
      const altitude = launch*landing;
      flight.weight = air*altitude;
      headTarget.set(takeoff.x+flightOffset.x*1.6*landing,
        headHome.y+altitude*flight.motion.flightHeight*(.65+.055*flightOffset.y+.10*lap),
        takeoff.z+flightOffset.z*1.5*landing);
    }
    if (!chainStarted) return;
    const radiusScale = 1+(marchScale-1)*weights.y+(FLIGHT_SCALE-1)*air
      +FLIGHT_SCALE*(3*flight.motion.spreadSize-1)*weights.w;
    const lengthScale = 1+(marchScale*properties.marchBoneLength/100-1)*weights.y
      +(FLIGHT_SCALE-1)*weights.z+(2*FLIGHT_SCALE-1)*weights.w;
    const heightRatio = MathUtils.lerp(1,properties.marchHeight/100,weights.y);
    noodle.step(dt,headTarget,lengthScale,radiusScale,gravity,flightPhrase ? flight : undefined,{
      heightRatio, groundWidth:1+weights.y, holdPose,
    });
    for (const {surface,target,targetVelocity} of bolts) {
      targetVelocity.copy(target);
      noodle.surfacePoint(surface,target);
      targetVelocity.subVectors(target,targetVelocity).multiplyScalar(1/dt);
    }
  }

  physics.onBeforeStep(dt => {
    if (dropTicks < DROP_TICKS) {
      const time = dropTicks++/DROP_HZ;
      while (emitted<BOLT_COUNT && bolts[emitted].place.release<=time) release(bolts[emitted++]);
      if (state === BOLT_STATE.DROP && !manualCue) return;
    }

    advanceNoodle(dt);
    const lift = 1-weights.x-weights.z-weights.w;
    const liftFraction = properties.standingLift/100;
    if (lift <= 0 || liftFraction === 0 || gravity === 0) return;
    for (let i=0; i<emitted; i++) {
      const bolt = bolts[i];
      const point = bolt.body.getWorldPoint(bolt.batch.model.localForcePoint);
      applyStandingForce(bolt.body,point,bolt.mass*gravity,lift,liftFraction);
    }
  });

  const noodleForce = new Vector3(), lever = new Vector3(), relativeVelocity = new Vector3();
  physics.onBeforeStep(dt => {
    const pull = properties.noodlePull;
    if (pull === 0) return;
    // Bring the stronger pull in with the lift so the initial heap can open up.
    const gathering = 1-weights.x;
    const tow = weights.y;
    const air = weights.z+weights.w;
    // Reserve the standing lift. Ground attraction can use the remaining weight
    // to follow a raised or lowered face without lifting a resting bolt free.
    const verticalBudget = gravity*(1-gathering*properties.standingLift/100);
    const stiffness = properties.flightStiffness*pull;
    const damping = 2*Math.sqrt(stiffness)*properties.flightDamping;
    const springGain = air/(1+dt*damping+dt*dt*stiffness);
    for (let i=0; i<emitted; i++) {
      const {body,mass,target,targetVelocity,batch} = bolts[i];
      const tip = body.getWorldPoint(batch.model.localForcePoint);
      lever.subVectors(tip,body.getWorldCenterOfMass());
      relativeVelocity.crossVectors(body.getAngularVelocity(),lever).add(body.getLinearVelocity());
      relativeVelocity.subVectors(targetVelocity,relativeVelocity);
      if (air>0 && stiffness>0) {
        noodleForce.subVectors(target,tip).multiplyScalar(stiffness);
        noodleForce.addScaledVector(relativeVelocity,damping).clampLength(0,4*stiffness)
          .multiplyScalar(mass*springGain);
        body.applyForce(noodleForce,tip,true);
      }
      if (air===1) continue;
      noodleForce.subVectors(target,tip);
      noodleForce.y *= gathering;
      const distance = noodleForce.length();
      // Rein in outliers while giving bolts in the pile space to pivot upright.
      const outside = Math.max(0,distance-PILE_RADIUS);
      const gatheringForce = Math.min(.32,.18*distance)+1.15*outside*gathering;
      const acceleration = MathUtils.lerp(gatheringForce,5*distance,tow);
      const groundDamping = MathUtils.lerp(NOODLE_DAMPING*Math.min(1,outside)*gathering,3,tow);
      noodleForce.setLength(acceleration);
      noodleForce.x += groundDamping*relativeVelocity.x;
      noodleForce.y += groundDamping*relativeVelocity.y*gathering;
      noodleForce.z += groundDamping*relativeVelocity.z;
      noodleForce.clampLength(0,MathUtils.lerp(MAX_NOODLE_ACCELERATION,24,tow)).multiplyScalar(mass*pull*(1-air));
      const limit = mass*verticalBudget*(1-air);
      noodleForce.y = gathering ? MathUtils.clamp(noodleForce.y,-limit,limit) : 0;
      body.applyForce(noodleForce,tip,true);
    }
  });

  // Box3D uses finite boxes. Extend the slab before a bolt can cross its edge,
  // including on steps when the attraction is off or the minimum width shrank.
  physics.onBeforeStep(dt => {
    let required = 0, substeps = 4;
    for (let i=0;i<emitted;i++) {
      const body = bolts[i].body;
      const p = body.getPosition(), v = body.getLinearVelocity();
      // Resolve fast landings in increments smaller than a bolt's shaft.
      if (p.y+Math.min(0,v.y)*dt<FLOOR+2) {
        substeps = Math.max(substeps,Math.ceil(-v.y*dt/.1));
      }
      const extent = Math.max(Math.abs(p.x)+dt*Math.abs(v.x),Math.abs(p.z)+dt*Math.abs(v.z));
      required = Math.max(required,extent+2); // Includes the longest bolt's half-length.
    }
    if (required>=groundHalfWidth) resizeGround(Math.max(groundHalfWidth*2,required*1.25),properties.groundFriction);
    return {substeps};
  });

  physics.onBeforeStep(dt => { shot.step(dt,weights.y,weights.z+weights.w,(flight.motion.spreadSize-1)*weights.w); });

  function stepSimulation(dt, scoreCycle, scoreAdvancing) {
    if (dt <= 0) return false;
    cycle = scoreCycle;
    scoreClockRunning = scoreAdvancing;
    elapsed += dt;
    const stepped = dropTicks < DROP_TICKS ? physics.step(dt,1/DROP_HZ,DROP_DURATION) : physics.step(dt);
    if (stepped) finished = !manualCue && cycle >= CHORUS_BARS && dropTicks === DROP_TICKS;
    return stepped;
  }

  const study = {
    root, shot, configurePhysics,
    get finished() { return finished; },
    get movement() { return state; },
    get state() {
      let meanHeight = 0, meanTilt = 0, meanRadius = 0, tipDistance = 0;
      for (let i=0; i<emitted; i++) {
        const bolt = bolts[i], pose = bolt.body.getTransform();
        tipDistance += bolt.target.distanceTo(bolt.body.getWorldPoint(bolt.batch.model.localForcePoint));
        meanHeight += pose.position.y - FLOOR;
        meanRadius += Math.hypot(pose.position.x,pose.position.z);
        meanTilt += Math.abs(axis.copy(UP).applyQuaternion(pose.rotation).y);
      }
      return { count:BOLT_COUNT, types:models.map(m=>m.id), colliders:colliderCount, elapsed,
        emitted, dropTime:dropTicks/DROP_HZ, meanHeight:meanHeight/Math.max(1,emitted),
        meanTilt:meanTilt/Math.max(1,emitted), meanRadius:meanRadius/Math.max(1,emitted),
        cycle, movement:state, meanTipDistance:tipDistance/Math.max(1,emitted),
        gravity, boltFriction:properties.boltFriction, groundFriction:properties.groundFriction, groundSize:properties.groundSize,
        noodlePull:properties.noodlePull, finished };
    },
    configureMotion(next) { flight.motion = next; },
    configure(next) {
      study.configureMotion(next.motion);
      configurePhysics(next.physics);
      ink.configure(next);
      const {wireframe,opacity} = next.materials.body;
      for (const {strokes} of batches) strokes.visible = !wireframe && opacity > 0;
    },
    resize(width,height) { ink.resize(width,height); },
    selectCue(cue) {
      manualCue = cue;
      scoreCue = cueAt(cycle);
      finished = false;
      enter(cue.state);
    },
    get activeCue() {
      const cue = manualCue ?? scoreCue;
      return cue.state === state ? cue : SCORE_CUES.find(entry=>entry.state===state);
    },
    *sampleAt(targetCycle) {
      // Start each seek with the seeded drop and replay the cues in order.
      const dropSteps = Math.min(DROP_TICKS,Math.floor(targetCycle/SCORE_CPS*DROP_HZ+1e-8));
      for (let i=1;i<=dropSteps;i++) {
        stepSimulation(1/DROP_HZ,i/DROP_HZ*SCORE_CPS,true);
        yield;
      }
      for (let index=1; index<SCORE_CUES.length; index++) {
        const cue = SCORE_CUES[index];
        if (cue.cycle > targetCycle) break;
        const end = Math.min(targetCycle,SCORE_CUES[index+1]?.cycle ?? CHORUS_BARS);
        const duration = (end-cue.cycle)/SCORE_CPS;
        // Replay the moving cues. For a stationary hold, only replay settling.
        const seconds = cue.state === BOLT_STATE.STANDING ? Math.min(STANDING_SETTLE_TIME,duration) : duration;
        const steps = Math.max(1,Math.ceil(seconds/PHYSICS_STEP));
        for (let i=1;i<=steps;i++) {
          const cycle = Math.min(end,cue.cycle+(i-1)*PHYSICS_STEP*SCORE_CPS);
          stepSimulation(PHYSICS_STEP,cycle,true);
          yield;
        }
      }
      if (targetCycle >= SCORE_CUES[1].cycle) stepSimulation(PHYSICS_STEP,targetCycle,true);
      updateInstances();
    },
    step(dt, scoreCycle, scoreAdvancing) {
      if (!stepSimulation(dt,scoreCycle,scoreAdvancing)) return false;
      updateInstances();
      return true;
    },
    dispose() {
      physics.dispose(); noodle.dispose(); root.removeFromParent(); ink.dispose();
      for (const {solid,strokes,model} of batches) {
        solid.dispose(); strokes.dispose(); model.geometry.dispose(); model.linework.dispose();
      }
    },
  };
  study.configure(settings);
  release(bolts[emitted++]);
  updateInstances();
  return study;
}
