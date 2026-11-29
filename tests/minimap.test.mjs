import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Box3, Vector3 } from 'three';
import { activeMapLayer, mapPixel, mapProjection, mapWorld } from '../src/game/minimap.ts';

test('a planta usa a mesma escala em X e Z e a marca volta ao ponto de mundo', () => {
  const box = new Box3(new Vector3(-6, -2, -4), new Vector3(6, 8, 4));
  const projection = mapProjection(box);
  assert.deepEqual(mapPixel({ x: 0, z: 0 }, projection), { x: 144, y: 92 });
  const p = { x: 2.25, z: -3.3 }, pixel = mapPixel(p, projection);
  const roundTrip = mapWorld(pixel.x, pixel.y, projection);
  assert.ok(Math.abs(roundTrip.x - p.x) < 1e-9 && Math.abs(roundTrip.z - p.z) < 1e-9);
  assert.equal(mapPixel({ x: 1, z: 0 }, projection).x - 144, mapPixel({ x: 0, z: 1 }, projection).y - 92);
  assert.ok(mapProjection(new Box3(new Vector3(), new Vector3(0, 5, 0))).scale > 0);
});

test('a referência sobe junto do piloto, conserva o piso junto da soleira e não inventa andares no GLB', () => {
  const floors = [{ key: 'all', elevation: 0 }, { key: 24, elevation: 3.4 }, { key: 22, elevation: 0.2 }];
  assert.equal(activeMapLayer(floors, -0.2), 22);
  assert.equal(activeMapLayer(floors, 2.8, 22), 22);
  assert.equal(activeMapLayer(floors, 3.36, 22), 24);
  assert.equal(activeMapLayer(floors, 3.24, 24), 24);
  assert.equal(activeMapLayer(floors, 3.15, 24), 22);
  assert.equal(activeMapLayer(floors.slice(0, 1), 3.6), 'all');
});
