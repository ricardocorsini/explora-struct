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

function arena(t, boxes = [[0, -0.2, 0, 24, 0.4, 32]], layout = {}) {
  const world = new R.World({ x: 0, y: -24, z: 0 });
  const vertices = [],
    indices = [];
  for (const [x, y, z, w, h, d] of boxes) {
    const geometry = (
      h === 0 ? new T.PlaneGeometry(w, d).rotateX(-Math.PI / 2) : new T.BoxGeometry(w, h, d)
    ).translate(x, y, z);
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
      ...layout,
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
    const target = !player.ledgeState && mission.aim(camera, player, input.fire);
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

const slab = [0, 2.85, -3, 8, 0.3, 6]; // topo em y = 3, borda em z = 0

function approach(t, boxes = [slab], spawn = [0, 1.64, 0.48]) {
  const fixture = arena(t, boxes);
  fixture.player.checkpoint.set(...spawn);
  fixture.player.reset(true);
  return fixture;
}

for (const fps of [30, 60]) {
  test('pendura com as duas mãos e só sobe com um segundo comando a ' + fps + ' fps', (t) => {
    const { player, frame, cues } = approach(t);
    for (let i = 0; i < fps / 2; i++) frame({ moveZ: 1, jumpHeld: true }, fps);
    assert.equal(player.ledgeState, 'hanging');
    assert.equal(cues.filter(([cue]) => cue === 'grab').length, 1);
    assert.equal(player.actor.muzzle.parent.visible, false);
    const hang = player.feet.clone();
    assert.ok(Math.abs(hang.z - 0.335) < 0.02 && Math.abs(hang.y - 1.54) < 0.02);
    for (let i = 0; i < fps; i++) frame({ aim: true, fire: true, dash: i === 0 }, fps);
    assert.equal(player.ledgeState, 'hanging');
    assert.equal(player.weaponRaised, false);
    assert.ok(player.feet.distanceTo(hang) < 0.001);
    frame({ jump: true, jumpHeld: true }, fps);
    assert.equal(player.ledgeState, 'climbing');
    for (let i = 0; i < fps; i++) {
      frame({ jumpHeld: true }, fps);
      if (player.feet.y < 3) assert.ok(player.feet.z > 0.29);
    }
    assert.equal(player.ledgeState, null);
    assert.ok(player.grounded && player.feet.y > 3 && player.feet.z < -0.4);
    assert.equal(player.actor.muzzle.parent.visible, true);
  });
}

test('soltar a laje afasta o piloto e retoma a queda; reiniciar limpa a pegada', (t) => {
  const { player, frame } = approach(t);
  for (let i = 0; i < 10; i++) frame({ moveZ: 1 });
  assert.equal(player.ledgeState, 'hanging');
  const start = player.feet.clone();
  frame({ moveZ: -1 });
  assert.equal(player.ledgeState, null);
  for (let i = 0; i < 10; i++) frame({ moveZ: 1 });
  assert.ok(player.feet.y < start.y - 0.3 && !player.ledgeState);
  player.reset(true);
  for (let i = 0; i < 10; i++) frame({ moveZ: 1 });
  assert.equal(player.ledgeState, 'hanging');
  player.reset(true);
  assert.equal(player.ledgeState, null);
  frame();
  assert.equal(player.actor.muzzle.parent.visible, true);
});

test('passar ao lado, afastar-se ou cair fora de alcance não prende o personagem', (t) => {
  const { player, frame, cues } = approach(t);
  for (const [spawn, movement] of [
    [[0, 1.64, 0.48], { moveX: 1 }],
    [[0, 1.64, 0.48], { moveZ: -1 }],
    [[0, 1.64, 0.48], {}],
    [[0, 1.64, 2.2], { moveZ: 1 }],
    [[0, 1.0, 0.43], { moveZ: 1 }],
    [[0, 3.04, -0.6], { moveZ: -1, run: true }],
  ]) {
    player.checkpoint.set(...spawn);
    player.reset(true);
    for (let i = 0; i < 65; i++) frame(movement);
    assert.ok(player.feet.y < 1 && !player.ledgeState, JSON.stringify([spawn, movement]));
  }
  assert.ok(!cues.some(([cue]) => cue === 'grab'));
});

for (const [reason, boxes] of [
  ['pilar estreito', [[0, 1.5, -0.3, 0.6, 3, 0.6]]],
  ['parapeito sem profundidade', [[0, 2.85, -0.09, 8, 0.3, 0.18]]],
  ['teto sobre a chegada', [slab, [0, 4.24, -2, 8, 0.2, 4]]],
  ['viga no caminho da subida', [slab, [0, 3.85, 0.42, 8, 0.12, 0.2]]],
])
  test('rejeita a pegada em ' + reason, (t) => {
    const { player, frame, cues } = approach(t, boxes);
    for (let i = 0; i < 60; i++) frame({ moveZ: 1 });
    assert.ok(!cues.some(([cue]) => cue === 'grab') && player.feet.y < 1);
  });

test('uma laje de face única aceita aproximação oblíqua e alinha o personagem à borda', (t) => {
  const { player, frame } = approach(t, [[0, 3, -3, 8, 0, 6]]);
  player.yaw = Math.PI / 6;
  for (let i = 0; i < 22; i++) frame({ moveZ: 1 });
  assert.equal(player.ledgeState, 'hanging');
  assert.ok(Math.cos(player.heading) < -0.995);
  frame({ lookX: Math.PI / 2 });
  frame({ moveX: 1 });
  assert.equal(player.ledgeState, null, 'O direcional de soltura acompanha a câmera');
});

test('o mesmo vão permite pousar, agarrar ou cair conforme a trajetória do salto', (t) => {
  const { player, frame } = approach(t, [slab, [0, 2.85, 5.6, 8, 0.3, 8]], [0, 3.03, 3.05]);
  function jump(holdTicks, stopAt) {
    player.reset(true);
    for (let i = 0; i < 12; i++) frame();
    let forward = true;
    for (let i = 0; i < 100; i++) {
      if (player.feet.z <= stopAt) forward = false;
      frame({ jump: i === 0, jumpHeld: i < holdTicks, moveZ: Number(forward), run: forward });
      if (player.ledgeState) return 'pendurado';
      if (player.grounded && player.feet.z < 0) return 'pouso';
      if (player.feet.y < 1) return 'queda';
    }
    assert.fail('O salto não chegou a um desfecho');
  }
  assert.equal(jump(17, -Infinity), 'pouso');
  assert.equal(jump(1, -Infinity), 'pendurado');
  assert.equal(jump(1, 0.99), 'queda');
});

const airRoute = [new T.Vector3(-2, 2.35, -3), new T.Vector3(2, 2.35, -3)];
const ground = [0, -0.2, 0, 24, 0.4, 32];
function swoopArena(t, boxes = [ground], layout = { airPatrol: airRoute }) {
  const fixture = arena(t, boxes, layout);
  const { mission, player } = fixture;
  player.checkpoint.set(0, 0.024, 1.4);
  player.reset(true);
  const step = (input = {}) => {
    player.step(tick, { moveX: 0, moveZ: 0, ...input });
    mission.step(tick, player);
    mission.frame(0, tick);
  };
  const until = (phase, limit = 300) => {
    for (let i = 0; i < limit && mission.flyer?.phase !== phase; i++) step();
    assert.equal(mission.flyer?.phase, phase);
  };
  return { ...fixture, step, until, flyer: mission.flyer };
}

test('rasante avisa, mantém a trajetória e permite esquivar e contra-atacar na curva', (t) => {
  const { mission, flyer, player, cues, camera, step, until } = swoopArena(t);
  const shoot = () => {
    player.pose(1, tick, 1);
    camera.position.copy(player.feet).y += 1.55;
    camera.lookAt(flyer.art.root.position);
    camera.updateMatrixWorld(true);
    player.actor.root.updateMatrixWorld(true);
    mission.aim(camera, player, true);
  };
  until('warning');
  assert.equal(cues.filter(([name]) => name === 'swoopWarning').length, 1);
  shoot();
  assert.equal(flyer.phase, 'warning');
  assert.equal(cues.filter(([name]) => name === 'shield').length, 1);
  for (let i = 0; i < 14; i++) step({ dash: i === 0, moveX: 1 });
  assert.equal(flyer.phase, 'warning');
  until('turn');
  assert.equal(mission.hearts, 3);
  shoot();
  assert.equal(flyer.phase, 'stunned');
  for (let i = 0; i < 300; i++) step();
  assert.equal(flyer.phase, 'stunned');
  until('return');
  until('patrol');
  assert.equal(cues.filter(([name]) => name === 'robot').length, 1);
});

test('um rasante que alcança o piloto tira exatamente um coração e recolhe seu drone', (t) => {
  const { mission, flyer, player, until, cues } = swoopArena(t);
  assert.ok(player.scout.launch());
  until('turn');
  assert.equal(mission.hearts, 2);
  assert.equal(player.scout.active, false);
  assert.equal(cues.filter(([name]) => name === 'hit').length, 1);
  mission.reset();
  assert.equal(mission.hearts, 3);
  assert.equal(flyer.phase, 'patrol');
  assert.ok(flyer.art.root.position.distanceTo(airRoute[0]) < 0.001);
  mission.showObjectives(false);
  assert.equal(flyer.art.root.parent.visible, false);
  assert.equal(
    mission.trace(new T.Vector3(-2, 2.35, 2), new T.Vector3(0, 0, -1), 10).flyer,
    undefined,
  );
});

test('a parede impede o alerta e intercepta o pulso antes da sentinela', (t) => {
  const { mission, flyer, step, cues } = swoopArena(t, [ground, [0, 2, -1, 12, 4, 0.3]]);
  for (let i = 0; i < 360; i++) step();
  assert.equal(flyer.phase, 'patrol');
  assert.ok(!cues.some(([name]) => name === 'swoopWarning'));
  const eye = new T.Vector3(0, 2, 2);
  const target = mission.trace(eye, flyer.art.root.position.clone().sub(eye).normalize(), 12);
  assert.equal(target.flyer, undefined);
  assert.ok(target.distance < 4);
});

test('num cenário importado a ronda aérea exige espaço para toda a envergadura', (t) => {
  const layout = { relays: airRoute.map((p) => p.clone().setY(0)), patrols: [] };
  const open = swoopArena(t, [ground], layout);
  assert.ok(open.flyer && Math.abs(open.flyer.art.root.position.y - 2.35) < 0.001);
  const blocked = swoopArena(t, [ground, [0, 2.35, -2.55, 0.18, 3, 0.12]], layout);
  assert.equal(blocked.flyer, null);
});

test('o rasante freia antes de um obstáculo depois da esquiva e refaz o caminho até a ronda', (t) => {
  const wallZ = 2.55;
  const { flyer, mission, step, until } = swoopArena(t, [ground, [0, 1.6, wallZ, 14, 3.2, 0.15]]);
  until('warning');
  for (let i = 0; i < 13; i++) step({ moveX: 1, dash: i === 0 });
  until('turn');
  assert.ok(flyer.art.root.position.z <= wallZ - 0.075 - 0.55);
  assert.ok(flyer.art.root.position.z > 1.4);
  assert.equal(mission.hearts, 3);
  const atTurn = flyer.art.root.rotation.y;
  for (let i = 0; i < 50; i++) step();
  assert.ok(Math.abs(flyer.art.root.rotation.y - atTurn) > 0.8);
  until('patrol');
  assert.ok(Math.abs(flyer.art.root.position.z - airRoute[0].z) < 0.01);
});

test('os dois personagens chegam à mesma borda com as mãos, o emissor e o drone no mesmo lugar', (t) => {
  const runs = ['explorer', 'inspector'].map((id) => {
    const fixture = approach(t);
    const { player } = fixture;
    player.actor.setPilot(id);
    return fixture;
  });
  function compare() {
    const [a, b] = runs.map((r) => r.player);
    assert.equal(a.ledgeState, b.ledgeState);
    assert.ok(a.feet.distanceTo(b.feet) < 0.001);
    for (const attachment of ['muzzle', 'dock']) {
      const at = (p) => p.actor[attachment].getWorldPosition(new T.Vector3());
      assert.ok(at(a).distanceTo(at(b)) < 0.001);
    }
  }
  assert.notEqual(runs[0].player.actor.root.name, runs[1].player.actor.root.name);
  for (const { frame } of runs) for (let n = 0; n < 20; n++) frame({ moveZ: 1 });
  assert.equal(runs[0].player.ledgeState, 'hanging');
  compare();
  for (const { frame } of runs) {
    frame({ jump: true, jumpHeld: true });
    for (let n = 0; n < 9; n++) frame();
  }
  assert.equal(runs[0].player.ledgeState, 'climbing');
  compare();
  for (const { player, frame, cues } of runs) {
    for (let n = 0; n < 40; n++) frame();
    assert.ok(player.grounded);
    frame({ aim: true, fire: true });
    assert.ok(cues.some(([cue]) => cue === 'pulse'));
    assert.ok(player.scout.launch());
    player.scout.recall();
    assert.equal(player.actor.scout.root.parent, player.actor.dock);
  }
  compare();
});

test('os acabamentos acompanham a transparência da câmera após trocar de personagem', (t) => {
  const { player } = arena(t);
  for (const id of ['inspector', 'explorer', 'inspector']) {
    player.actor.setPilot(id);
    player.actor.setOpacity(0.42);
    player.actor.root.traverseVisible((node) => {
      if (node.isMesh && node.material.alphaHash) assert.equal(node.material.opacity, 0.42);
    });
    player.actor.setOpacity(1);
  }
});

test('scanner marca o relé próximo do drone, mantém o alvo ao recolher e expira no tempo de jogo', t => {
  const relays = [new T.Vector3(0, 0, 5), new T.Vector3(0, 4.2, -5)];
  const { player, mission, cues } = arena(t, undefined, { relays });
  assert.ok(player.scout.launch());
  mission.scan(relays[1].clone().add(new T.Vector3(0, 2, 0)));
  player.scout.recall();
  assert.equal(mission.nearestRelay(player.feet), 0);
  assert.equal(mission.scannedRelay, 1);
  mission.frame(60, 0.1);
  assert.equal(mission.scannedRelay, 1);
  for (let i = 0; i < 719; i++) mission.step(tick, player);
  assert.equal(mission.scannedRelay, 1);
  mission.step(tick, player);
  mission.step(tick, player);
  assert.equal(mission.scannedRelay, -1);
  assert.equal(cues.filter(([cue]) => cue === 'scan').length, 1);
});

test('scanner respeita alcance em metros, ativação, reinício e modo Passeio', t => {
  const origin = new T.Vector3();
  const { mission } = arena(t, undefined, { relays: [new T.Vector3(0, 30, 0), new T.Vector3(31, 0, 0)] });
  mission.scan(origin);
  assert.equal(mission.scannedRelay, 0);
  mission.beacons[0].on = true;
  mission.scan(origin);
  assert.equal(mission.scannedRelay, -1);
  mission.scan(new T.Vector3(1, 0, 0));
  assert.equal(mission.scannedRelay, 1);
  mission.reset();
  mission.showObjectives(false);
  mission.scan(origin);
  assert.equal(mission.scannedRelay, -1);
  assert.equal(mission.wave.visible, false);
});

test('scanner informa altura relativa ao piloto e tolera pequenas diferenças de piso', async () => {
  const { scanElevation } = await server.ssrLoadModule('/src/game/mission.ts');
  assert.equal(scanElevation(4.24), '4,2 m acima do piloto');
  assert.equal(scanElevation(-3.2), '3,2 m abaixo do piloto');
  assert.equal(scanElevation(-0.12), 'à altura do piloto');
});
