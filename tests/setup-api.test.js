import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { createSetupHandler } from '../server/setup-api.js';
import { defaultSetup, validateSetup } from '../src/settings.js';

test('the inherited setup API round-trips the studio and rejects foreign writes', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'bolt-setup-'));
  const file = join(dir, 'settings.json');
  const handler = createSetupHandler(file);

  async function request(method, body, id = '21-bolt') {
    const req = Readable.from(body ? [JSON.stringify(body)] : []);
    Object.assign(req, { method, url: '/api/setup', headers: {
      host: '127.0.0.1:1234', 'content-type': 'application/json', 'x-sketch-id': id,
    } });
    let value;
    const headers = {};
    const res = { setHeader(key, data) { headers[key] = data; }, end(json) { value = JSON.parse(json); } };
    await handler(req, res, () => assert.fail('Unexpected route'));
    return { value, status: res.statusCode, headers };
  }

  try {
    const defaults = defaultSetup();
    assert.deepEqual((await request('GET')).value, defaults);
    const setup = defaultSetup();
    setup.generation.seed = 784;
    setup.motion = { ...setup.motion, speed: 1.75, playing: false };
    setup.lighting.directional.height = 17;
    setup.lighting.spotlight.enabled = true;
    setup.lighting.fill.castShadow = true;
    setup.lighting.environment.rotation = 22;
    setup.lighting.occlusion.enabled = true;
    setup.focus.enabled = true;
    setup.bloom.enabled = true;
    setup.studio.backgroundStart = '#365889';
    setup.studio.backgroundStop = '#100819';
    setup.darkPalette.backgroundStart = '#46523b';
    setup.darkPalette.backgroundStop = '#030b0a';
    setup.drafting.darkMode = true;
    setup.audio.enabled = false;
    setup.bassVoice.note = 48;
    setup.materials.body.roughness = .16;
    setup.materials.body.wireframe = true;
    setup.paletteId = 'glacier';
    setup.camera.distance = 12;
    setup.visibility.fps = true;

    assert.equal((await request('PUT', setup, '20-cocoon')).status, 409);
    assert.equal((await request('PUT', setup)).status, 200);
    const saved = await request('GET');
    assert.equal(saved.headers['X-Sketch-Id'], '21-bolt');
    assert.deepEqual(saved.value, setup);
    assert.deepEqual(JSON.parse(await readFile(file, 'utf8')), setup);
    assert.equal((await request('PUT', { ...setup, motion: { speed: -1 } })).status, 400);
    assert.equal((await request('PUT', { ...setup, bassVoice: { waveform: 'pink' } })).status, 400);
    assert.deepEqual((await request('GET')).value, setup);

    assert.deepEqual(validateSetup({}), defaults);
    assert.equal(validateSetup({ version: 1, materials: { body: { color: '#f8f4e9' } } }).materials.body.color, '#ffffff');
    assert.equal(validateSetup({ version: 1, materials: { body: { color: '#dd4422' } } }).materials.body.color, '#dd4422');
    assert.equal(validateSetup({ version: 2, materials: { body: { color: '#f8f4e9' } } }).materials.body.color, '#f8f4e9');
    const early = { ...setup, version: 0, motion: { feedSpeed: 1.75, playing: false },
      studio: { background: '#365889' }, darkPalette: { background: '#46523b' }, bassVoice: undefined };
    assert.equal((await request('PUT', early)).status, 200);
    assert.deepEqual((await request('GET')).value, {
      ...setup,
      studio: { ...defaults.studio, backgroundStart: '#365889' },
      darkPalette: { ...defaults.darkPalette, backgroundStart: '#46523b' },
      bassVoice: defaults.bassVoice,
    });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
