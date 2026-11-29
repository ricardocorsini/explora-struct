import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import * as T from 'three';
import R from '@dimforge/rapier3d-compat';
import { createServer } from 'vite';

let server, Player, Mission, ShoulderBoom;
const tick = 1 / 60;
before(async () => {
  await R.init();
  server = await createServer({
    configFile: false,
    appType: 'custom',
    optimizeDeps: { noDiscovery: true, include: [] },
    server: { middlewareMode: true, hmr: false, watch: null, ws: false },
  });
  ({ Player } = await server.ssrLoadModule('/src/game/player.ts'));
  ({ Mission } = await server.ssrLoadModule('/src/game/mission.ts'));
  ({ ShoulderBoom } = await server.ssrLoadModule('/src/game/camera.ts'));
});
after(() => server?.close());

function arena(t, boxes = [[0, -0.2, 0, 24, 0.4, 32]]) {
  const world = new R.World({ x: 0, y: -24, z: 0 });
  const vertices = [],
    indices = [];
  for (const [x, y, z, w, h, d] of boxes) {
    const geometry = new T.BoxGeometry(w, h, d).translate(x, y, z);
    const base = vertices.length / 3;
    for (const i of geometry.index.array) indices.push(base + i);
    vertices.push(...geometry.attributes.position.array);
    geometry.dispose();
  }
  const terrain = world.createCollider(
    R.ColliderDesc.trimesh(
      Float32Array.from(vertices),
      Uint32Array.from(indices),
      R.TriMeshFlags.FIX_INTERNAL_EDGES,
    ),
  );
  world.step();
  const scene = new T.Scene(),
    cues = [];
  const audio = { play: (...args) => cues.push(args) };
  const level = {
    world,
    terrain,
    layout: {
      spawn: new T.Vector3(0, 0.025, 5),
      yaw: 0,
      relays: [new T.Vector3(0.8, 0, -6)],
      patrols: [],
    },
  };
  const player = new Player(level, scene, audio);
  const mission = new Mission(level, audio, () => {});
  scene.add(mission.root);
  player.armed = true;
  const camera = new T.PerspectiveCamera(60, 1.5, 0.055, 200);
  let time = 0;
  function frame(command = {}, fps = 60) {
    const input = { moveX: 0, moveZ: 0, lookX: 0, lookY: 0, aim: false, fire: false, ...command };
    const dt = 1 / fps;
    player.look(input, dt);
    for (let i = 0; i < 60 / fps; i++) player.step(tick, input);
    player.frame(camera, 1, dt, time);
    const target = mission.aim(camera, player, input.fire);
    mission.frame(time, dt);
    time += dt;
    return target;
  }
  t.after(() => {
    mission.dispose();
    player.dispose();
    world.free();
  });
  for (let i = 0; i < 14; i++) frame();
  return { world, player, mission, camera, scene, cues, frame };
}

for (const fps of [30, 60])
  test('correr, saltar e acertar o relé durante o impulso lateral a ' + fps + ' fps', (t) => {
    const { player, mission, camera, frame, cues } = arena(t, [
      [0, -0.2, 8.5, 24, 0.4, 13],
      [0, -0.2, -8, 24, 0.4, 16],
    ]);
    for (let i = 0; i < fps && player.feet.z > 3.15; i++) frame({ run: true, moveZ: 1 }, fps);
    assert.ok(player.feet.z <= 3.15);
    frame({ run: true, moveZ: 1, jump: true, jumpHeld: true }, fps);
    let crossed = false;
    for (let i = 0; i < fps; i++) {
      frame({ run: true, moveZ: 1, jumpHeld: true }, fps);
      if (player.grounded && player.feet.z < 0) {
        crossed = true;
        break;
      }
    }
    assert.ok(crossed, 'O salto deve atravessar o vão entre os dois pisos');
    for (let i = 0; i < fps / 2; i++) frame({}, fps);
    const at = mission.beacons[0].art.root.position.clone().add(new T.Vector3(0, 1.24, 0));
    const to = at
      .clone()
      .sub(player.feet)
      .sub(new T.Vector3(0, 1.46, 0));
    const r = Math.hypot(to.x, to.z),
      shoulder = camera.aspect * 0.56;
    player.yaw = Math.atan2(to.x, -to.z) - Math.asin(shoulder / r);
    player.pitch = Math.atan2(to.y, Math.sqrt(r * r - shoulder * shoulder));
    for (let i = 0; i < fps / 3; i++) frame({ aim: true }, fps);
    const sight = player.sight.clone();
    assert.ok(sight.distanceTo(at) < 0.53);
    const start = player.feet.clone();
    for (let i = 0; i < Math.round(fps * 0.2); i++) {
      frame({ aim: true, dash: i === 0, moveX: 1, fire: i === Math.floor(fps * 0.12) }, fps);
      const projected = sight.clone().project(camera);
      assert.ok(Math.hypot(projected.x, projected.y) < 0.005, 'Desvio da mira durante o impulso');
    }
    assert.ok(player.feet.x > start.x + 2);
    assert.equal(mission.count, 1);
    assert.ok(cues.some(([cue]) => cue === 'dash'));
  });

test('um comando de câmera solta imediatamente o ponto mirado', (t) => {
  const { player, frame } = arena(t);
  for (let i = 0; i < 30; i++) frame({ aim: true });
  frame({ aim: true, dash: true, moveX: 1 });
  assert.ok(player.dashFocus);
  const yaw = player.yaw;
  frame({ aim: true, lookX: 0.16 });
  assert.equal(player.dashFocus, null);
  assert.ok(Math.abs(player.yaw - yaw - 0.16) < 1e-8);
});

test('uma parede intercepta os disparos durante o impulso mirado', (t) => {
  const { player, mission, cues, frame } = arena(t, [
    [0, -0.2, 0, 24, 0.4, 32],
    [0, 1.5, 0, 12, 3, 0.3],
  ]);
  for (let i = 0; i < 25; i++) frame({ aim: true });
  assert.ok(Math.abs(player.sight.z - 0.15) < 0.01);
  for (let i = 0; i < 12; i++) frame({ aim: true, fire: true, dash: i === 0, moveX: 1 });
  assert.equal(mission.count, 0);
  assert.ok(cues.some(([cue]) => cue === 'pulse'));
});

test('passos no piso não disparam pousos; queda alta flexiona as pernas, gera poeira e som mais forte', (t) => {
  const { player, scene, frame, cues } = arena(t);
  assert.ok(!cues.some(([cue]) => cue === 'land'));
  frame({ jump: true, jumpHeld: false });
  for (let i = 0; i < 60; i++) frame();
  const light = cues.filter(([cue]) => cue === 'land');
  assert.equal(light.length, 1);
  player.checkpoint.y = 3.2;
  player.reset(true);
  for (let i = 0; i < 120 && !player.grounded; i++) frame();
  const all = cues.filter(([cue]) => cue === 'land');
  assert.equal(all.length, 2);
  assert.ok(all[1][1] > light[0][1] + 0.25);
  const dust = scene.getObjectByName('Poeira do pouso');
  assert.ok(dust.visible);
  assert.ok(player.actor.root.getObjectByName('Quadril').position.y < 0.67);
  for (let i = 0; i < 60; i++) frame({ moveZ: 1, run: true });
  assert.equal(dust.visible, false);
  frame();
  assert.ok(player.brake > 0.2);
});

test('a câmera recolhe imediatamente diante de um pilar e volta sem oscilar na borda', (t) => {
  const { world, camera } = arena(t);
  const boom = new ShoulderBoom(),
    eye = new T.Vector3(0, 1.4, 2);
  const back = new T.Vector3(0, 0, 1);
  const pillar = world.createCollider(R.ColliderDesc.cuboid(0.25, 2, 0.25).setTranslation(0, 1, 4));
  world.step();
  const solve = () => boom.solve(world, eye, back, 4.5, camera, tick);
  const blocked = solve();
  assert.ok(blocked > 1.35 && blocked < 1.75);
  eye.x = 1.2;
  for (let i = 0; i < 4; i++) assert.equal(solve(), blocked);
  eye.x = 0;
  assert.equal(solve(), blocked);
  world.removeCollider(pillar, true);
  world.step();
  let last = blocked;
  for (let i = 0; i < 60; i++) {
    const current = solve();
    assert.ok(current >= last && current - last < 0.36);
    last = current;
  }
  assert.ok(last > 4.48);
});

test('a subida de um degrau suaviza a altura da câmera sem atrasar o salto', (t) => {
  const { player, frame } = arena(t, [
    [0, -0.2, 0, 24, 0.4, 32],
    [0, 0.09, 0, 10, 0.18, 3],
  ]);
  let stepped = false;
  for (let i = 0; i < 85; i++) {
    const feet = player.feet.y,
      eye = player.eyeHeight;
    frame({ moveZ: 1 });
    if (player.feet.y - feet > 0.08) {
      assert.ok(player.eyeHeight - eye < player.feet.y - feet);
      stepped = true;
      break;
    }
  }
  assert.ok(stepped);
  frame({ jump: true, jumpHeld: true });
  assert.ok(Math.abs(player.eyeHeight - player.feet.y - 1.46) < 0.001);
});

test('a passada lateral muda de lado enquanto o tronco continua voltado para a mira', (t) => {
  const { player, frame } = arena(t);
  const hip = player.actor.root.getObjectByName('Quadril').children[0];
  for (const side of [-1, 1]) {
    let range = 0;
    const start = player.feet.x;
    for (let i = 0; i < 45; i++) {
      frame({ aim: true, moveX: side });
      range = Math.max(range, Math.abs(hip.rotation.z));
    }
    assert.ok((player.feet.x - start) * side > 1);
    assert.ok(Math.abs(player.heading - Math.PI) < 0.001);
    assert.ok(range > 0.22);
  }
});
