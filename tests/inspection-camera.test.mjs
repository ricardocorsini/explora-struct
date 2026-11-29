import assert from 'node:assert/strict';
import test from 'node:test';
import { Box3, OrthographicCamera, PerspectiveCamera, Vector3 } from 'three';
import { InspectionCamera, inspectionPresets } from '../src/game/inspection-camera.ts';

const model = new Box3(new Vector3(-43, 2, -14), new Vector3(97, 18, 21));
const center = model.getCenter(new Vector3());

function assertInFrame(camera, bounds = model) {
  for (const x of [bounds.min.x, bounds.max.x])
    for (const y of [bounds.min.y, bounds.max.y])
      for (const z of [bounds.min.z, bounds.max.z]) {
        const ndc = new Vector3(x, y, z).project(camera);
        assert.ok(Math.abs(ndc.x) < 1 && Math.abs(ndc.y) < 1 && Math.abs(ndc.z) < 1,
          'O canto precisa caber no enquadramento: ' + ndc.toArray().join(', '));
      }
}

test('perspectiva e todas as vistas ortográficas enquadram um modelo alongado', () => {
  const inspection = new InspectionCamera();
  inspection.resize(1500, 800);
  inspection.open(model);
  for (const [id, { back }] of Object.entries(inspectionPresets)) {
    inspection.setPreset(id);
    const camera = inspection.camera;
    assert.ok(camera instanceof (id === 'perspective' ? PerspectiveCamera : OrthographicCamera));
    const direction = camera.position.clone().sub(center).normalize();
    assert.ok(direction.distanceTo(new Vector3(...back).normalize()) < 1e-8);
    assertInFrame(camera);
  }
});

test('redimensionar a tela preserva o modelo inteiro e a proporção da projeção', () => {
  const inspection = new InspectionCamera();
  inspection.resize(1440, 720);
  inspection.open(model);
  inspection.resize(375, 720);
  assert.equal(inspection.camera.aspect, 375 / 720);
  assertInFrame(inspection.camera);
  inspection.setPreset('plan');
  assertInFrame(inspection.camera);
  inspection.resize(1210, 630);
  const camera = inspection.camera;
  assert.ok(Math.abs((camera.right - camera.left) / (camera.top - camera.bottom) - 1210 / 630) < 1e-10);
  const right = center.clone().add(new Vector3(1, 0, 0)).project(camera);
  const up = center.clone().add(new Vector3(0, 0, -1)).project(camera);
  assert.ok(right.x > 0 && Math.abs(right.y) < 1e-8);
  assert.ok(up.y > 0 && Math.abs(up.x) < 1e-8);
  assertInFrame(camera);
});

test('o enquadramento aceita limites de uma peça e volta aos limites do modelo', () => {
  const inspection = new InspectionCamera();
  const part = new Box3(new Vector3(78, 2, 4), new Vector3(81, 9, 6));
  const partCenter = part.getCenter(new Vector3());
  const assertCentered = () => {
    const { x, y } = partCenter.clone().project(inspection.camera);
    assert.ok(Math.abs(x) < 1e-8 && Math.abs(y) < 1e-8);
  };
  inspection.open(model);
  inspection.fit(part);
  assertCentered();
  assertInFrame(inspection.camera, part);
  inspection.setPreset('right');
  assertInFrame(inspection.camera, part);
  assertCentered();
  inspection.fit();
  assertInFrame(inspection.camera);
});

test('a câmera expõe uma cópia serializável da vista, alvo e enquadramento', () => {
  const inspection = new InspectionCamera();
  assert.equal(inspection.snapshot(), null);
  inspection.resize(1000, 500);
  inspection.open(model);
  inspection.setPreset('plan');
  const first = inspection.snapshot();
  assert.equal(first.preset, 'plan');
  assert.equal(first.aspect, 2);
  assert.ok(new Vector3(...first.target).distanceTo(center) < 1e-9);
  assert.deepEqual(first.frame, { min: model.min.toArray(), max: model.max.toArray() });
  assert.deepEqual(JSON.parse(JSON.stringify(first)), first);
  inspection.camera.zoom = 2;
  assert.equal(inspection.snapshot().zoom, 2);
  assert.equal(first.zoom, 1);
  inspection.close();
  assert.equal(inspection.snapshot(), null);
});

test('a restauração recupera o alvo, o zoom e a projeção ortográfica em tela redimensionada', () => {
  const inspection = new InspectionCamera();
  inspection.resize(1000, 500);
  inspection.open(model);
  inspection.setPreset('plan');
  const state = inspection.snapshot();
  state.target[0] += 8;
  state.position[0] += 8;
  state.zoom = 2.4;
  inspection.setPreset('perspective');
  inspection.resize(700, 570);
  inspection.restore(state);
  const current = inspection.snapshot();
  assert.equal(current.preset, 'plan');
  assert.ok(new Vector3(...current.target).distanceTo(new Vector3(...state.target)) < 1e-7);
  assert.deepEqual(current.frame, state.frame);
  assert.ok(new Vector3(...current.position).distanceTo(new Vector3(...state.position)) < 1e-7);
  assert.equal(current.zoom, 2.4);
  assert.equal(current.aspect, 700 / 570);
  assert.ok(new Vector3(...state.target).project(inspection.camera).length() < 1);
});
