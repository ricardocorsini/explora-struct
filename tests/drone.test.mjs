import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import R from '@dimforge/rapier3d-compat';
import { BoxGeometry, PerspectiveCamera, Scene, Vector3 } from 'three';
import { createServer } from 'vite';

const dt = 1 / 60;
let server, Player;

before(async () => {
  await R.init();
  server = await createServer({
    configFile: false,
    appType: 'custom',
    optimizeDeps: { noDiscovery: true, include: [] },
    server: { middlewareMode: true, hmr: false, watch: null, ws: false },
  });
  ({ Player } = await server.ssrLoadModule('/src/game/player.ts'));
});
after(async () => {
  await server?.close();
});

// A fase usa uma única malha triangular, tal como um GLB ou IFC importado.
function sceneWith(t, boxes = []) {
  const world = new R.World({ x: 0, y: -24, z: 0 });
  world.timestep = dt;
  const positions = [],
    indices = [];
  for (const [x, y, z, width, height, depth] of [[0, -0.1, 0, 30, 0.2, 30], ...boxes]) {
    const mesh = new BoxGeometry(width, height, depth).translate(x, y, z);
    const first = positions.length / 3;
    positions.push(...mesh.attributes.position.array);
    for (const index of mesh.index.array) indices.push(first + index);
    mesh.dispose();
  }
  const terrain = world.createCollider(
    R.ColliderDesc.trimesh(
      new Float32Array(positions),
      new Uint32Array(indices),
      R.TriMeshFlags.FIX_INTERNAL_EDGES,
    ),
  );
  world.step();
  const player = new Player(
    { world, terrain, layout: { spawn: new Vector3(0, 0.025, 0), yaw: 0 } },
    new Scene(),
    { play() {} },
  );
  const drone = player.scout;
  t.after(() => {
    player.dispose();
    world.free();
  });
  function advance(frames, commands = {}) {
    const input = {
      moveX: 0,
      moveZ: 0,
      jump: false,
      jumpHeld: false,
      jetHeld: false,
      run: false,
      ...commands,
    };
    for (let i = 0; i < frames; i++) {
      if (drone.active) {
        drone.step(dt, input);
        player.step(dt);
      } else player.step(dt, input);
    }
  }
  advance(12);
  return { player, drone, advance };
}

test('empuxo contínuo, direção relativa à câmera, queda e pouso', (t) => {
  const { player, drone, advance } = sceneWith(t);
  const start = player.feet.clone();
  assert.ok(drone.launch());
  const launch = drone.position.clone();
  advance(55, { jetHeld: true });
  assert.ok(drone.relativeHeight > 3 && drone.thrusting);
  drone.yaw = Math.PI / 2;
  advance(30, { jetHeld: true, moveZ: 1 });
  assert.ok(drone.position.x > launch.x + 1.2);
  assert.ok(Math.abs(drone.position.z - launch.z) < 0.02);
  const high = drone.position.y;
  advance(65);
  assert.ok(drone.velocity.y < 0 && drone.position.y < high && !drone.thrusting);
  advance(130);
  assert.ok(drone.grounded && Math.abs(drone.velocity.y) < 0.01);
  assert.ok(drone.position.y > 0.16 && drone.position.y < 0.21);
  assert.ok(player.feet.distanceTo(start) < 0.01);
  drone.recall();
  assert.equal(player.actor.scout.root.parent, player.actor.dock);
  assert.equal(drone.active, false);
});

test('laje e parede interceptam o drone durante o impulso e a translação', (t) => {
  const { drone, advance } = sceneWith(t, [
    [0, 2.8, 0, 15, 0.2, 15],
    [0, 1.35, -3, 11, 2.7, 0.2],
  ]);
  assert.ok(drone.launch());
  advance(150, { jetHeld: true, moveZ: 1, run: true });
  assert.ok(drone.position.y > 2.48 && drone.position.y < 2.54, String(drone.position.y));
  assert.ok(drone.position.z > -2.45 && drone.position.z < -2.35, String(drone.position.z));
  assert.equal(drone.velocity.y, 0);
  const camera = new PerspectiveCamera();
  drone.yaw = Math.PI;
  drone.frame(camera, 1, dt, 1);
  assert.ok(camera.position.z > -2.76, 'A câmera deve manter distância da parede');
  drone.yaw = 0;
  advance(80, { moveX: 1 });
  assert.ok(drone.position.x > 3 && drone.grounded);
});

test('o lançamento procura espaço livre e recusa um compartimento fechado', (t) => {
  const front = [0, 1, -0.6, 3, 2, 0.1];
  const open = sceneWith(t, [front]);
  assert.ok(open.drone.launch());
  assert.ok(open.drone.position.x > 0.8 && open.drone.position.z > -0.5);
  const closed = sceneWith(t, [
    front,
    [0, 1, 0.6, 3, 2, 0.1],
    [0.6, 1, 0, 0.1, 2, 3],
    [-0.6, 1, 0, 0.1, 2, 3],
    [0, 1.95, 0, 3, 0.1, 3],
  ]);
  assert.equal(closed.drone.launch(), false);
  assert.equal(closed.player.actor.scout.root.parent, closed.player.actor.dock);
});

test('lançar no salto deixa o piloto pousar e recolher preserva seu ponto de retorno', (t) => {
  const { player, drone, advance } = sceneWith(t);
  const checkpoint = player.checkpoint.clone();
  advance(8, { jump: true, jumpHeld: true });
  assert.ok(player.feet.y > 0.7);
  assert.ok(drone.launch());
  advance(150, { jetHeld: true });
  assert.ok(player.grounded && player.feet.y < 0.05 && drone.position.y > 8);
  drone.setEquipped(false);
  assert.equal(drone.active, false);
  assert.equal(player.actor.scout.root.visible, false);
  assert.equal(drone.launch(), false);
  assert.ok(player.checkpoint.equals(checkpoint));
  drone.setEquipped(true);
  assert.ok(drone.launch());
  player.reset(true);
  assert.equal(drone.active, false);
  assert.ok(player.actor.scout.root.visible);
});
