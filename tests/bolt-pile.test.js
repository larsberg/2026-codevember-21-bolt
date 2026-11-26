import assert from 'node:assert/strict';
import test from 'node:test';
import { createBoltPile } from '../src/bolt-pile.js';
import { initPhysics, PHYSICS_STEP } from '../src/physics.js';
import { defaultSetup } from '../src/settings.js';

test('seeded compound Box3D bolts collide and settle near the origin', async () => {
  await initPhysics();
  const settings = defaultSetup();
  const impacts = [];
  const pile = createBoltPile(settings, impact => impacts.push(impact));
  const rebuild = createBoltPile(settings);
  try {
    assert.equal(pile.state.count, 24);
    assert.equal(new Set(pile.root.children.map(bolt => bolt.name)).size, 10);
    assert.ok(pile.state.colliders > pile.state.count);
    assert.deepEqual(pile.root.children.map(bolt => bolt.position), rebuild.root.children.map(bolt => bolt.position));
    const startRadius = pile.state.meanRadius;
    for (let frame = 0; frame < 60 * 20; frame++) pile.step(PHYSICS_STEP);
    assert.ok(pile.state.finished);
    assert.ok(pile.state.meanRadius < startRadius * .38);
    assert.ok(impacts.length > 5);
    assert.equal(impacts.length, pile.state.strikes);
    assert.ok(impacts.every(impact => impact.speed > 0 && Number.isInteger(impact.pair)));
    assert.equal(pile.step(PHYSICS_STEP), false);
  } finally {
    pile.dispose();
    rebuild.dispose();
  }
});
