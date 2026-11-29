import assert from 'node:assert/strict';
import test from 'node:test';
import { Box3, Vector3 } from 'three';
import { InspectionSection, sectionSteps } from '../src/game/inspection-section.ts';

const box = (min, max) => new Box3(new Vector3(...min), new Vector3(...max));
const model = box([-6, 0, -4], [6, 10, 4]);

test('o corte horizontal usa metros do modelo e a inversão conserva a posição', () => {
  const cut = new InspectionSection(model);
  assert.deepEqual(cut.availableAxes, ['y', 'x', 'z']);
  assert.equal(cut.snapshot(), null);
  cut.select('y');
  cut.move(300);
  assert.deepEqual(cut.snapshot(), { axis: 'y', position: 3, inverted: false });
  assert.deepEqual(cut.controls(), { axis: 'y', position: 3, inverted: false, step: 300 });
  assert.equal(cut.plane.distanceToPoint(new Vector3(0, 1, 0)), 2);
  assert.equal(cut.plane.distanceToPoint(new Vector3(0, 4, 0)), -1);
  const saved = cut.snapshot();
  cut.invert();
  assert.deepEqual(cut.snapshot(), { axis: 'y', position: 3, inverted: true });
  assert.equal(cut.plane.distanceToPoint(new Vector3(0, 1, 0)), -2);
  assert.equal(cut.plane.distanceToPoint(new Vector3(0, 4, 0)), 1);
  assert.equal(saved.inverted, false);
  assert.equal(cut.plane, cut.planes[0]);
  cut.clear();
  assert.deepEqual(cut.planes, []);
  assert.equal(cut.controls(), null);
});

test('os cortes verticais têm limites do modelo e não ativam eixos sem extensão', () => {
  const cut = new InspectionSection(model);
  cut.select('z');
  cut.move(-1);
  assert.equal(cut.controls().position, -4);
  cut.move(sectionSteps + 10);
  assert.deepEqual(cut.controls(), { axis: 'z', position: 4, inverted: false, step: sectionSteps });
  cut.move(Infinity);
  assert.equal(cut.controls().position, 4);
  cut.select('z'); // Clicar no eixo ativo preserva a coordenada escolhida.
  assert.equal(cut.controls().position, 4);
  cut.select('x');
  assert.deepEqual(cut.snapshot(), { axis: 'x', position: 0, inverted: false });
  assert.equal(cut.plane.distanceToPoint(new Vector3(2, 0, 0)), -2);
  const flat = new InspectionSection(box([-2, 0, 0], [2, 3, 0]));
  assert.deepEqual(flat.availableAxes, ['y', 'x']);
  flat.select('z');
  assert.equal(flat.plane, null);
});

test('a seleção só é limpa quando a peça inteira fica do lado recortado', () => {
  const cut = new InspectionSection(model);
  cut.select('y');
  const lower = box([-1, 1, -1], [1, 4, 1]);
  const upper = box([-1, 6, -1], [1, 10, 1]);
  const spanning = box([-1, 3, -1], [1, 7, 1]);
  assert.equal(cut.mayShow(lower), true);
  assert.equal(cut.mayShow(upper), false);
  assert.equal(cut.mayShow(spanning), true);
  cut.invert();
  assert.equal(cut.mayShow(lower), false);
  assert.equal(cut.mayShow(upper), true);
  assert.equal(cut.mayShow(spanning), true);
});

test('um corte recuperado conserva a coordenada e o semiespaço ou volta a ficar desligado', () => {
  const cut = new InspectionSection(model);
  cut.restore({ axis: 'z', position: 2.71, inverted: true });
  assert.deepEqual(cut.snapshot(), { axis: 'z', position: 2.71, inverted: true });
  assert.ok(cut.plane.distanceToPoint(new Vector3(0, 0, 3)) > 0);
  assert.ok(cut.plane.distanceToPoint(new Vector3(0, 0, 0)) < 0);
  cut.restore(null);
  assert.deepEqual(cut.planes, []);
});
