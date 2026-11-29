import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import * as T from 'three';
import R from '@dimforge/rapier3d-compat';
import { createServer } from 'vite';
import { CutTrigger } from '../src/game/input.ts';
import { findCutTarget } from '../src/game/cutter.ts';

let server, buildLevel, ModelScene, Mission, ShoulderBoom;
before(async () => {
  server = await createServer({
    configFile: false,
    appType: 'custom',
    optimizeDeps: { noDiscovery: true, include: [] },
    server: { middlewareMode: true, hmr: false, watch: null, ws: false },
  });
  const engine = await server.ssrLoadModule('/src/game/level.ts');
  await engine.initEngines();
  buildLevel = engine.buildLevel;
  ({ ModelScene } = await server.ssrLoadModule('/src/game/model-scene.ts'));
  ({ ShoulderBoom } = await server.ssrLoadModule('/src/game/camera.ts'));
  ({ Mission } = await server.ssrLoadModule('/src/game/mission.ts'));
});
after(() => server?.close());

test('o gatilho só emite na soltura, distingue os tamanhos e admite cancelamento', () => {
  const trigger = new CutTrigger();
  trigger.setPressed(true, 10);
  trigger.setPressed(false, 30);
  assert.equal(trigger.sizeAt(1400), 'drone');
  assert.equal(trigger.takeReleased(), 'drone');
  assert.equal(trigger.takeReleased(), null);
  trigger.setPressed(true, 1500);
  assert.equal(trigger.sizeAt(2050), 'pilot');
  trigger.setPressed(false, 2200);
  assert.equal(trigger.takeReleased(), 'pilot');
  trigger.setPressed(true, 2500);
  trigger.cancel();
  trigger.setPressed(true, 3100);
  trigger.setPressed(false, 3200);
  assert.equal(trigger.takeReleased(), null);
});

function scene(t, scale) {
  const root = new T.Group();
  const wall = new T.Mesh(new T.BoxGeometry(6 / scale, 4 / scale, 0.4 / scale));
  wall.userData.recortavel = true;
  wall.position.y = 2 / scale;
  const floor = new T.Mesh(new T.BoxGeometry(12 / scale, 0.3 / scale, 12 / scale));
  floor.position.y = -0.15 / scale;
  root.add(wall, floor);
  const model = new ModelScene(
    {
      content: root,
      bounds: new T.Box3().setFromObject(root),
      original: false,
      info: { filename: 'recortes.glb' },
    },
    scale,
    scale === 1 ? 'm' : 'mm',
    null,
  );
  const level = buildLevel(model);
  t.after(() => {
    level.dispose();
    model.dispose();
  });
  return level;
}

for (const scale of [1, 0.001]) {
  test(
    'recortes atravessam a parede, mantêm as bordas e atualizam o dano, escala ' + scale,
    (t) => {
      const level = scene(t, scale);
      const direction = new T.Vector3(0, 0, -1);
      const origin = new T.Vector3(0, 2, 3);
      const ray = new T.Ray(origin, direction);
      const distance = (p) => level.terrain.castRay(new R.Ray(p, direction), 6, false);
      const target = findCutTarget(level.cuttable, ray, distance(origin));
      assert.ok(target);
      assert.equal(findCutTarget(level.cuttable, ray, 0.5), null);
      assert.ok(Math.abs(target.depth - 0.4) < 1e-4);
      assert.equal(level.measureDamage().percent, 0);
      const boom = new ShoulderBoom();
      const camera = new T.PerspectiveCamera(60, 1.5, 0.055);
      const cameraDistance = () => boom.solve(level.world, origin, direction, 4.5, camera, 1 / 60);
      const atWall = cameraDistance();
      assert.ok(atWall < 3);
      assert.ok(level.cut(target, 'drone'));
      for (let i = 0; i < 90; i++) cameraDistance();
      assert.ok(cameraDistance() > 4.49);
      assert.equal(distance(origin), -1);
      const mission = new Mission(level, { play() {} }, () => {});
      t.after(() => mission.dispose());
      mission.showObjectives(false);
      assert.equal(mission.trace(origin, direction, 6).distance, 6);
      assert.ok(distance(origin.clone().add(new T.Vector3(0.75, 0, 0))) > 0);
      const partial = level.measureDamage().percent;
      assert.ok(partial > 0 && partial < 60);
      assert.equal(findCutTarget(level.cuttable, ray, distance(origin)), null);
      assert.equal(level.cut(target, 'drone'), false);
      assert.equal(level.measureDamage().percent, partial);
      const hull = new R.RoundCylinder(0.125, 0.425, 0.045);
      const upright = { x: 0, y: 0, z: 0, w: 1 };
      assert.equal(
        level.terrain.castShape(
          { x: 0, y: 0, z: 0 },
          hull,
          origin,
          upright,
          direction,
          0.01,
          6,
          false,
        ),
        null,
      );
      const body = new R.Capsule(0.53, 0.3);
      assert.ok(
        level.terrain.castShape(
          { x: 0, y: 0, z: 0 },
          body,
          origin,
          upright,
          direction,
          0.01,
          6,
          false,
        ),
      );
      origin.x = 0.75;
      const wider = findCutTarget(level.cuttable, ray, distance(origin));
      assert.ok(wider);
      assert.ok(level.cut(wider, 'pilot'));
      assert.equal(
        level.terrain.castShape(
          { x: 0, y: 0, z: 0 },
          body,
          origin,
          upright,
          direction,
          0.01,
          6,
          false,
        ),
        null,
      );
      assert.ok(level.measureDamage().percent > partial);
      const edge = origin.clone().add(new T.Vector3(1.3, 0, 0));
      assert.ok(distance(edge) > 0);
      assert.ok(mission.trace(edge, direction, 6).distance < 6);
    },
  );
}
