import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import * as T from 'three';
import { createServer } from 'vite';
import { ifcFaceOwner } from '../src/import/ifc-data.ts';

let server, InspectionSelection;
before(async () => {
  server = await createServer({
    configFile: false,
    appType: 'custom',
    optimizeDeps: { noDiscovery: true, include: [] },
    server: { middlewareMode: true, hmr: false, watch: null, ws: false },
  });
  ({ InspectionSelection } = await server.ssrLoadModule('/src/game/inspection-selection.ts'));
});
after(() => server?.close());

const camera = new T.OrthographicCamera(-10, 10, 10, -10, 0.01, 100);
camera.position.set(0, 0, 10);
camera.lookAt(0, 0, 0);
camera.updateMatrixWorld();

function geometry(centers) {
  const vertices = centers.flatMap(([x, y]) => [x - 0.4, y - 0.4, 0, x + 0.4, y - 0.4, 0, x, y + 0.4, 0]);
  const geo = new T.BufferGeometry().setAttribute('position', new T.Float32BufferAttribute(vertices, 3));
  geo.setIndex(Array.from({ length: vertices.length / 3 }, (_, i) => i));
  return geo;
}
const material = () => new T.MeshBasicMaterial({ side: T.DoubleSide });
function pick(selector, x, y) {
  const point = new T.Vector3(x, y, 0).project(camera);
  return selector.pick(point.x, point.y, camera);
}

test('a busca conserva as fronteiras entre intervalos e rejeita faces fora da malha', () => {
  const owners = Uint32Array.of(0, 11, 3, 22, 5, 11);
  assert.deepEqual([-1, 0, 2, 3, 4, 5, 7, 8, 2.5].map((f) => ifcFaceOwner(owners, f, 8)),
    [undefined, 11, 11, 22, 22, 11, 11, undefined, undefined]);
});

test('destaca todos os intervalos da peça IFC, sem pintar o vizinho no mesmo lote', (t) => {
  const root = new T.Group();
  root.position.set(1, 2, 0);
  root.scale.set(2, 3, 1);
  const a = new T.Mesh(geometry([[-2, 0], [0, 0], [2, 0]]), material());
  const b = new T.Mesh(geometry([[0, 2]]), material());
  root.add(a, b);
  const selection = new InspectionSelection(root, new Map([
    [a, Uint32Array.of(0, 11, 1, 22, 2, 11)], [b, Uint32Array.of(0, 11)],
  ]));
  t.after(() => selection.dispose());
  assert.equal(pick(selection, 1, 2)?.expressId, 22);
  const part = pick(selection, -3, 2);
  assert.equal(part?.expressId, 11);
  assert.equal(pick(selection, 1, 8)?.expressId, 11);
  const bounds = selection.show(part);
  const overlays = selection.highlight.children;
  assert.equal(overlays.length, 3);
  assert.ok(overlays.slice(0, 2).every((o) => o.geometry !== a.geometry &&
    o.geometry.getAttribute('position').count === 3));
  assert.deepEqual(overlays.slice(0, 2).map((o) => o.geometry.getAttribute('position').getX(2)), [-2, 2]);
  assert.equal(overlays[2].geometry, b.geometry);
  assert.ok(bounds.min.x < -3 && bounds.max.x > 5 && bounds.max.y > 8);
  let sharedDisposed = false, partialsDisposed = 0;
  b.geometry.addEventListener('dispose', () => { sharedDisposed = true; });
  for (const o of overlays.slice(0, 2)) o.geometry.addEventListener('dispose', () => partialsDisposed++);
  selection.clear();
  assert.equal(partialsDisposed, 2);
  assert.equal(sharedDisposed, false);
  assert.equal(selection.highlight.children.length, 0);
  assert.equal(pick(selection, 9, 9), null);
});

test('uma peça recortável continua identificável quando a geometria ganha novos triângulos', (t) => {
  const root = new T.Group(), mesh = new T.Mesh(geometry([[0, 0]]), material());
  root.add(mesh);
  const selection = new InspectionSelection(root, new Map([[mesh, Uint32Array.of(0, 17)]]));
  t.after(() => selection.dispose());
  mesh.geometry.dispose();
  mesh.geometry = geometry([[0, 0], [2, 0]]);
  const picked = pick(selection, 2, 0);
  assert.equal(picked?.expressId, 17);
  assert.ok(selection.show(picked).max.x > 2);
});

test('no GLB um clique resolve o nome e somente a instância atingida', (t) => {
  const root = new T.Group();
  const mesh = new T.InstancedMesh(geometry([[0, 0]]), material(), 2);
  mesh.name = 'PilarLeste';
  mesh.userData.name = 'Pilar Leste';
  mesh.setMatrixAt(0, new T.Matrix4().makeTranslation(-2, 0, 0));
  mesh.setMatrixAt(1, new T.Matrix4().makeTranslation(2, 0, 0));
  root.add(mesh);
  const selection = new InspectionSelection(root);
  t.after(() => selection.dispose());
  const part = pick(selection, 2, 0);
  assert.equal(part?.format, 'GLB');
  assert.equal(part?.name, 'Pilar Leste');
  assert.equal(part?.instanceId, 1);
  assert.ok(selection.show(part).min.x > 1);
  assert.equal(selection.highlight.children.length, 1);
  mesh.visible = false;
  assert.equal(pick(selection, 2, 0), null);
});
