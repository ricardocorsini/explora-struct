import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import * as T from 'three';
import { createServer } from 'vite';
import { ifcFaceOwner } from '../src/import/ifc-data.ts';
import { InspectionSection } from '../src/game/inspection-section.ts';
import { ifcStyleColor, inspectionOpacity } from '../src/game/inspection-styles.ts';

let server, InspectionSelection, measureLengths, formatMeasuredLength, InspectionViewStore, inspectionViewKey;
before(async () => {
  server = await createServer({
    configFile: false,
    appType: 'custom',
    optimizeDeps: { noDiscovery: true, include: [] },
    server: { middlewareMode: true, hmr: false, watch: null, ws: false },
  });
  ({ InspectionSelection } = await server.ssrLoadModule('/src/game/inspection-selection.ts'));
  ({ measureLengths, formatMeasuredLength } = await server.ssrLoadModule('/src/game/inspection-measure.ts'));
  ({ InspectionViewStore, inspectionViewKey } = await server.ssrLoadModule('/src/game/inspection-views.ts'));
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
const outlines = (selection) => selection.objects.getObjectByName('Arestas de inspeção');
function pick(selector, x, y) {
  const point = new T.Vector3(x, y, 0).project(camera);
  return selector.pick(point.x, point.y, camera);
}
function screen(point, view = camera) {
  view.updateMatrixWorld();
  const pos = point.clone().project(view);
  return { x: 500 * (pos.x + 1), y: 500 * (1 - pos.y), width: 1000, height: 1000, radius: 12 };
}

test('vistas locais separam conteúdo e escala, conservam apontamentos e lidam com armazenamento indisponível', () => {
  const values = new Map();
  const local = () => ({
    getItem: (key) => values.get(key), setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key),
  });
  const state = {
    camera: { preset: 'plan', position: [0, 10, 0], target: [0, 0, 0], aspect: 1, zoom: 1,
      frame: { min: [-2, 0, -3], max: [2, 2, 3] } },
    visibility: { hidden: [{ format: 'IFC', expressId: 7 }], isolated: { format: 'IFC', expressId: 8 } },
    section: { axis: 'y', position: 0.9, inverted: true }, filters: { floor: 12, category: 'IfcSlab' },
    style: 'ifc', opacity: 45,
  };
  const note = { text: 'Revisar a laje', anchor: { kind: 'ifc', globalId: '01teste', point: [0, 1, 0] } };
  const key = inspectionViewKey('ifc-teste', 0.001);
  const store = new InspectionViewStore(local);
  const saved = store.add(key, ' Galeria ', state, note);
  const reopened = new InspectionViewStore(local);
  assert.deepEqual(reopened.read(key), [{ id: saved.id, name: 'Galeria', state, note }]);
  assert.equal(reopened.rename(key, saved.id, ' Reunião ')[0].name, 'Reunião');
  assert.deepEqual(reopened.read(inspectionViewKey('ifc-teste', 0.01)), []);
  assert.deepEqual(reopened.read(inspectionViewKey('ifc-outro', 0.001)), []);
  assert.deepEqual(reopened.remove(key, saved.id), []);
  assert.equal(values.has(key), false);
  values.set(key, '[{"id":"antigo","name":"inválido"}]');
  assert.deepEqual(reopened.read(key), []);
  const blocked = new InspectionViewStore(() => { throw Error('sem armazenamento'); });
  assert.equal(blocked.add(key, 'Galeria', state, note), null);
});

test('uma vista GLB reaplica o índice da malha e da instância em uma nova importação', (t) => {
  const make = () => {
    const root = new T.Group();
    const sheet = new T.Mesh(geometry([[-2, 0]]), material());
    const instanced = new T.InstancedMesh(geometry([[0, 0]]), material(), 2);
    instanced.setMatrixAt(0, new T.Matrix4().makeTranslation(0, 0, 1));
    instanced.setMatrixAt(1, new T.Matrix4().makeTranslation(0, 0, -1));
    root.add(sheet, instanced);
    const selection = new InspectionSelection(root);
    t.after(() => selection.dispose());
    return selection;
  };
  const original = make();
  original.hide(pick(original, 0, 0));
  original.isolate(pick(original, 0, 0));
  const snapshot = JSON.parse(JSON.stringify(original.visibilitySnapshot()));
  assert.deepEqual(snapshot, {
    hidden: [{ format: 'GLB', meshIndex: 1, instanceId: 0 }],
    isolated: { format: 'GLB', meshIndex: 1, instanceId: 1 },
  });
  const reopened = make();
  reopened.restoreVisibilitySnapshot(snapshot);
  assert.equal(pick(reopened, 0, 0)?.instanceId, 1);
  assert.equal(pick(reopened, -2, 0), null);
  assert.equal(reopened.visibility, 'isolated');
  reopened.restoreVisibility();
  assert.equal(pick(reopened, 0, 0)?.instanceId, 0);
});

test('a distância, a projeção horizontal e o desnível usam metros e conservam o sinal', () => {
  const a = new T.Vector3(10, -2, -6), b = new T.Vector3(13, 10, -2);
  assert.deepEqual(measureLengths(a, b), { distance: 13, horizontal: 5, rise: 12 });
  assert.deepEqual(measureLengths(b, a), { distance: 13, horizontal: 5, rise: -12 });
  assert.equal(formatMeasuredLength(12, 'm'), '12 m');
  assert.equal(formatMeasuredLength(12, 'cm'), '1.200 cm');
  assert.equal(formatMeasuredLength(12, 'mm'), '12.000 mm');
  assert.equal(formatMeasuredLength(-0.04, 'cm', true), '-4 cm');
  assert.equal(formatMeasuredLength(0.04, 'cm', true), '+4 cm');
  assert.equal(formatMeasuredLength(-0, 'm', true), '0 m');
});

test('o encaixe tem raio em pixels, favorece vértices e não oferece a diagonal da malha', (t) => {
  const root = new T.Group();
  root.add(new T.Mesh(new T.PlaneGeometry(4, 4), material()));
  const selection = new InspectionSelection(root);
  t.after(() => selection.dispose());
  const view = camera.clone();
  for (const zoom of [1, 2.5]) {
    view.zoom = zoom;
    view.updateProjectionMatrix();
    const corner = screen(new T.Vector3(-2, 2, 0), view);
    const vertex = selection.snap({ ...corner, x: corner.x - 6, y: corner.y - 6 }, view);
    assert.equal(vertex?.kind, 'vertex');
    assert.ok(vertex.point.distanceTo(new T.Vector3(-2, 2, 0)) < 1e-7);
    const top = screen(new T.Vector3(0, 2, 0), view);
    const edge = selection.snap({ ...top, y: top.y - 11 }, view);
    assert.equal(edge?.kind, 'edge');
    assert.ok(edge.point.distanceTo(new T.Vector3(0, 2, 0)) < 1e-7);
    assert.equal(selection.snap({ ...top, y: top.y - 13 }, view), null);
    assert.equal(selection.snap(screen(new T.Vector3(), view), view)?.kind, 'surface');
  }
});

test('as arestas oclusas e as peças filtradas não são alvos de medição', (t) => {
  const root = new T.Group();
  const facade = new T.Mesh(new T.PlaneGeometry(8, 8), material());
  facade.position.z = 2;
  const inside = new T.Mesh(new T.PlaneGeometry(4, 4), material());
  root.add(facade, inside);
  const selection = new InspectionSelection(root, new Map([
    [facade, Uint32Array.of(0, 11)], [inside, Uint32Array.of(0, 22)],
  ]));
  t.after(() => selection.dispose());
  const corner = screen(new T.Vector3(2, 2, 0));
  assert.equal(selection.snap(corner, camera)?.kind, 'surface');
  const cut = new T.Plane(new T.Vector3(0, 0, -1), 1);
  assert.equal(selection.snap(corner, camera, cut)?.kind, 'vertex');
  selection.filterIfc(new Set([22]));
  assert.equal(selection.snap(corner, camera)?.kind, 'vertex');
  const across = new T.Plane(new T.Vector3(-1, 0, 0), 0);
  assert.equal(selection.snap(corner, camera, across), null);
  assert.equal(selection.snap(screen(new T.Vector3(0, 2, 0)), camera, across)?.kind, 'edge');
  selection.filterIfc(new Set([11]));
  assert.equal(selection.snap(corner, camera, cut), null);
});

test('o encaixe em perspectiva devolve a posição 3D correta sobre uma aresta oblíqua', (t) => {
  const view = new T.PerspectiveCamera(45, 1, 0.01, 100);
  view.position.set(0, 0, 10);
  view.lookAt(0, 0, 0);
  const root = new T.Group();
  const panel = new T.Mesh(new T.PlaneGeometry(6, 4), material());
  panel.rotation.y = 0.6;
  root.add(panel);
  root.updateMatrixWorld();
  const selection = new InspectionSelection(root);
  t.after(() => selection.dispose());
  const target = panel.localToWorld(new T.Vector3(1.6, 2, 0));
  const hit = selection.snap(screen(target, view), view);
  assert.equal(hit?.kind, 'edge');
  assert.ok(hit.point.distanceTo(target) < 1e-6);
});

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

test('isola o pilar inteiro em lotes diferentes e restaura os grupos originais em um clique', (t) => {
  const root = new T.Group();
  const masonry = new T.Mesh(geometry([[-2, 0], [0, 0], [2, 0]]), [material(), material()]);
  masonry.geometry.addGroup(0, 6, 0);
  masonry.geometry.addGroup(6, 3, 1);
  const trim = new T.Mesh(geometry([[0, 2]]), material());
  const floor = new T.Mesh(geometry([[0, -2]]), material());
  const extra = new T.Group();
  root.add(masonry, trim, floor);
  const selection = new InspectionSelection(root, new Map([
    [masonry, Uint32Array.of(0, 17, 1, 28, 2, 17)],
    [trim, Uint32Array.of(0, 17)], [floor, Uint32Array.of(0, 39)],
  ]), [extra]);
  t.after(() => selection.dispose());
  const originalGroups = masonry.geometry.groups;
  const originalMaterial = masonry.material;
  const id = masonry.geometry.index;
  const piece = pick(selection, -2, 0);
  selection.show(piece);
  selection.isolate(piece);
  assert.equal(selection.visibility, 'isolated');
  assert.deepEqual(masonry.geometry.groups, [{ start: 0, count: 3, materialIndex: 0 },
    { start: 6, count: 3, materialIndex: 1 }]);
  assert.equal(masonry.geometry.index, id);
  assert.equal(pick(selection, -2, 0)?.expressId, 17);
  assert.equal(pick(selection, 2, 0)?.expressId, 17);
  assert.equal(pick(selection, 0, 2)?.expressId, 17);
  assert.equal(selection.highlight.children.length, 3);
  assert.equal(pick(selection, 0, 0), null);
  assert.equal(pick(selection, 0, -2), null);
  assert.equal(floor.layers.mask, 0);
  assert.equal(extra.visible, false);
  selection.restoreVisibility();
  assert.equal(selection.visibility, 'all');
  assert.equal(masonry.geometry.groups, originalGroups);
  assert.equal(masonry.material, originalMaterial);
  assert.equal(floor.layers.mask, 1);
  assert.equal(extra.visible, true);
  assert.equal(pick(selection, 0, 0)?.expressId, 28);
  assert.equal(pick(selection, 0, -2)?.expressId, 39);
});

test('ocultar na frente limpa o destaque e permite selecionar atrás sem ocultar o restante do lote', () => {
  const root = new T.Group();
  const batch = new T.Mesh(geometry([[0, 0], [2, 0]]), material());
  const behind = new T.Mesh(geometry([[0, 0]]), material());
  behind.position.z = -1;
  root.add(batch, behind);
  const selection = new InspectionSelection(root, new Map([
    [batch, Uint32Array.of(0, 31, 1, 32)], [behind, Uint32Array.of(0, 33)],
  ]));
  const materialBefore = batch.material, groupsBefore = batch.geometry.groups;
  const front = pick(selection, 0, 0);
  assert.equal(front?.expressId, 31);
  selection.show(front);
  selection.hide(front);
  assert.equal(selection.visibility, 'hidden');
  assert.deepEqual(batch.geometry.groups, [{ start: 3, count: 3, materialIndex: 0 }]);
  assert.equal(selection.highlight.children.length, 0);
  assert.equal(pick(selection, 0, 0)?.expressId, 33);
  assert.equal(pick(selection, 2, 0)?.expressId, 32);
  assert.throws(() => selection.withUnfilteredModel(() => {
    assert.equal(batch.geometry.groups, groupsBefore);
    assert.equal(pick(selection, 0, 0)?.expressId, 33); // A seleção conserva seu filtro.
    throw Error('Sem piso');
  }), /Sem piso/);
  assert.deepEqual(batch.geometry.groups, [{ start: 3, count: 3, materialIndex: 0 }]);
  selection.hide(pick(selection, 0, 0));
  assert.equal(pick(selection, 0, 0), null);
  selection.dispose();
  assert.equal(batch.material, materialBefore);
  assert.equal(batch.geometry.groups, groupsBefore);
  assert.equal(behind.layers.mask, 1);
  assert.equal(pick(selection, 0, 0)?.expressId, 31);
});

test('o filtro por conjunto IFC é visível e selecionável, sem substituir a ocultação manual', () => {
  const root = new T.Group();
  const mesh = new T.Mesh(geometry([[-2, 0], [0, 0], [2, 0]]), material());
  root.add(mesh);
  const originalMaterial = mesh.material;
  const selection = new InspectionSelection(root, new Map([[mesh, Uint32Array.of(0, 11, 1, 22, 2, 33)]]));
  selection.filterIfc(new Set([22, 33]));
  assert.equal(selection.visibility, 'all');
  assert.equal(pick(selection, -2, 0), null);
  assert.equal(pick(selection, 0, 0)?.expressId, 22);
  assert.equal(selection.ifcPiece(11)?.expressId, 11);
  assert.equal(selection.show(selection.ifcPiece(11)).isEmpty(), true);
  assert.deepEqual(mesh.geometry.groups, [{ start: 3, count: 6, materialIndex: 0 }]);
  selection.hide(selection.ifcPiece(22));
  assert.equal(pick(selection, 0, 0), null);
  selection.restoreVisibility();
  assert.equal(pick(selection, -2, 0), null);
  assert.equal(pick(selection, 0, 0)?.expressId, 22);
  selection.withUnfilteredModel(() => assert.equal(mesh.material, originalMaterial));
  assert.deepEqual(mesh.geometry.groups, [{ start: 3, count: 6, materialIndex: 0 }]);
  selection.filterIfc(new Set());
  assert.equal(mesh.layers.mask, 0);
  selection.dispose();
  assert.equal(mesh.layers.mask, 1);
  assert.equal(mesh.material, originalMaterial);
  assert.equal(pick(selection, -2, 0)?.expressId, 11);
});

test('ocultar uma malha GLB não equivale a ocultar suas filhas e preserva as camadas do arquivo', (t) => {
  const root = new T.Group();
  const parent = new T.Mesh(geometry([[0, 0]]), material());
  const child = new T.Mesh(geometry([[2, 0]]), material());
  const originallyHidden = new T.Mesh(geometry([[4, 0]]), material());
  originallyHidden.visible = false;
  parent.layers.enable(2);
  root.add(parent, originallyHidden);
  parent.add(child);
  const selection = new InspectionSelection(root);
  t.after(() => selection.dispose());
  selection.hide(pick(selection, 0, 0));
  assert.equal(parent.layers.mask, 0);
  assert.equal(parent.visible, true);
  const remaining = pick(selection, 2, 0);
  assert.equal(remaining?.mesh, child);
  selection.isolate(remaining);
  assert.equal(pick(selection, 2, 0)?.mesh, child);
  selection.restoreVisibility();
  assert.equal(parent.layers.mask, 5);
  assert.equal(pick(selection, 0, 0)?.mesh, parent);
  assert.equal(pick(selection, 2, 0)?.mesh, child);
  assert.equal(pick(selection, 4, 0), null);
});

test('um lote IFC recebe cores por peça sem alterar a seleção, o filtro ou o material original', () => {
  const root = new T.Group(), original = material();
  const geo = geometry([[-2, 0], [0, 0], [2, 0]]);
  const originalColors = new T.Float32BufferAttribute(new Float32Array(27).fill(0.5), 3);
  geo.setAttribute('color', originalColors);
  const mesh = new T.Mesh(geo, original);
  root.add(mesh);
  const selection = new InspectionSelection(root, new Map([[mesh, Uint32Array.of(0, 11, 1, 22, 2, 33)]]), [], {
    storeys: [],
    elements: [
      { expressId: 11, ifcClass: 'IfcColumn', storeyId: null, name: null, globalId: null },
      { expressId: 22, ifcClass: 'IfcBeam', storeyId: null, name: 'V22', globalId: null },
    ],
  });
  selection.filterIfc(new Set([11, 33]));
  const groups = geo.groups, originalArray = mesh.material;
  const target = pick(selection, -2, 0);
  selection.show(target);
  let tinted, tintedColors, disposed = 0;
  assert.equal(selection.setStyle('ifc'), true);
  assert.throws(() => selection.withAppearance(() => {
    [tinted] = mesh.material;
    tintedColors = geo.getAttribute('color');
    assert.notEqual(tinted, original);
    assert.equal(tinted.vertexColors, true);
    const colorAt = (i) => new T.Color(tintedColors.getX(i), tintedColors.getY(i), tintedColors.getZ(i));
    for (const [i, name] of [[0, 'IfcColumn'], [3, 'IfcBeam'], [6, null]]) {
      const expected = new T.Color(ifcStyleColor(name));
      assert.ok(colorAt(i).toArray().every((value, c) => Math.abs(value - expected.toArray()[c]) < 1 / 255));
    }
    assert.notEqual(ifcStyleColor('IfcColumn'), ifcStyleColor('IfcBeam'));
    tinted.addEventListener('dispose', () => { disposed++; });
    throw Error('fim do quadro');
  }), /fim do quadro/);
  assert.equal(mesh.material, originalArray);
  assert.equal(geo.getAttribute('color'), originalColors);
  assert.equal(geo.groups, groups);
  assert.equal(pick(selection, 0, 0), null);
  assert.equal(pick(selection, -2, 0)?.expressId, 11);
  assert.equal(selection.highlight.children.length, 1);
  selection.setStyle('original');
  selection.withAppearance(() => assert.equal(geo.getAttribute('color'), originalColors));
  selection.setStyle('ifc');
  selection.withAppearance(() => {
    assert.equal(mesh.material[0], tinted);
    assert.equal(geo.getAttribute('color'), tintedColors);
  });
  selection.dispose();
  assert.equal(disposed, 1);
  assert.equal(mesh.material, original);
});

test('a transparência preserva a cor, a textura e a cobertura alpha e reaproveita o material', () => {
  const root = new T.Group();
  const base = new T.MeshStandardMaterial({
    color: 0x8b2717, map: new T.Texture(), opacity: 0.8, alphaTest: 0.25, transparent: true,
  });
  const front = new T.Mesh(geometry([[0, 0]]), base);
  const side = new T.Mesh(geometry([[2, 0]]), base);
  root.add(front, side);
  const selection = new InspectionSelection(root);
  assert.equal(selection.setStyle('ifc'), false);
  assert.equal(selection.setStyle('transparent'), true);
  assert.equal(selection.setOpacity(inspectionOpacity.initial), inspectionOpacity.initial);
  const clone = selection.withAppearance(() => {
    assert.equal(front.material, side.material);
    assert.notEqual(front.material, base);
    assert.equal(front.material.color.getHex(), base.color.getHex());
    assert.equal(front.material.map, base.map);
    assert.equal(front.material.depthWrite, false);
    assert.ok(Math.abs(front.material.opacity - 0.36) < 1e-9);
    assert.ok(Math.abs(front.material.alphaTest - 0.1125) < 1e-9);
    return front.material;
  });
  assert.equal(front.material, base);
  assert.equal(pick(selection, 0, 0)?.mesh, front);
  assert.equal(selection.setOpacity(10), inspectionOpacity.min);
  selection.withAppearance(() => {
    assert.equal(front.material, clone);
    assert.equal(clone.opacity, 0.12);
  });
  selection.setOpacity(100);
  selection.withAppearance(() => assert.equal(front.material, base));
  selection.setStyle('original');
  selection.withAppearance(() => assert.equal(front.material, base));
  let disposed = 0, textureDisposed = 0;
  clone.addEventListener('dispose', () => { disposed++; });
  base.map.addEventListener('dispose', () => { textureDisposed++; });
  selection.dispose();
  assert.equal(disposed, 1);
  assert.equal(textureDisposed, 0);
});

test('as arestas não incluem a diagonal coplanar e ignoram triângulos filtrados no mesmo lote', () => {
  const root = new T.Group();
  const plan = new T.Mesh(new T.PlaneGeometry(2, 2), material());
  plan.position.x = 5;
  const batch = new T.Mesh(geometry([[-2, 0], [2, 0]]), material());
  root.add(plan, batch);
  const selection = new InspectionSelection(root, new Map([
    [plan, Uint32Array.of(0, 3)], [batch, Uint32Array.of(0, 11, 1, 22)],
  ]));
  selection.filterIfc(new Set([3, 22]));
  selection.setStyle('edges');
  selection.withAppearance(() => {
    const [planeEdge, batchEdge] = outlines(selection).children;
    assert.equal(planeEdge.geometry.getAttribute('position').count, 8);
    assert.equal(batchEdge.geometry.getAttribute('position').count, 6);
    const positions = batchEdge.geometry.getAttribute('position');
    assert.ok(Array.from(positions.array).filter((_, i) => i % 3 === 0).every((x) => x > 1));
  });
  const [planeEdge] = outlines(selection).children;
  selection.setStyle('original');
  assert.equal(outlines(selection).visible, false);
  selection.setStyle('edges');
  selection.withAppearance(() => assert.equal(outlines(selection).children[0], planeEdge));
  let disposed = 0;
  planeEdge.geometry.addEventListener('dispose', () => { disposed++; });
  selection.filterIfc(new Set([11]));
  selection.withAppearance(() => {
    assert.equal(outlines(selection).children.length, 1);
    const positions = outlines(selection).children[0].geometry.getAttribute('position');
    assert.ok(Array.from(positions.array).filter((_, i) => i % 3 === 0).every((x) => x < -1));
  });
  assert.equal(disposed, 1);
  selection.dispose();
});

test('o GLB instanciado renderiza só os sobreviventes sem mudar matrizes ou identidade do arquivo', (t) => {
  const root = new T.Group(), scene = new T.Scene();
  root.position.x = 3;
  scene.add(root);
  const mesh = new T.InstancedMesh(geometry([[0, 0]]), material(), 2);
  const front = new T.Matrix4().makeTranslation(0, 0, 1);
  const back = new T.Matrix4().makeTranslation(0, 0, -1);
  const backColor = new T.Color(0x0088ff);
  mesh.setMatrixAt(0, front);
  mesh.setMatrixAt(1, back);
  mesh.setColorAt(0, new T.Color(0xffaa00));
  mesh.setColorAt(1, backColor);
  root.add(mesh);
  const selection = new InspectionSelection(root);
  scene.add(selection.objects);
  t.after(() => selection.dispose());
  assert.equal(pick(selection, 3, 0)?.instanceId, 0);
  const corner = screen(new T.Vector3(3, 0.4, 0));
  assert.equal(selection.snap(corner, camera)?.point.z, 1);
  selection.hide(pick(selection, 3, 0));
  assert.equal(mesh.count, 2);
  assert.equal(mesh.layers.mask, 0);
  const originalFront = new T.Matrix4();
  mesh.getMatrixAt(0, originalFront);
  assert.ok(originalFront.equals(front));
  const views = selection.objects.children.find((child) => child !== selection.highlight);
  assert.equal(views.children.length, 1);
  const view = views.children[0];
  assert.equal(view.count, 1);
  assert.equal(view.geometry, mesh.geometry);
  assert.equal(view.matrix.elements[12], 3);
  const color = new T.Color();
  view.getColorAt(0, color);
  assert.ok(color.toArray().every((v, i) => Math.abs(v - backColor.toArray()[i]) < 1e-7));
  const visible = pick(selection, 3, 0);
  assert.equal(visible?.mesh, mesh);
  assert.equal(visible?.instanceId, 1);
  assert.equal(selection.snap(corner, camera)?.point.z, -1);
  assert.ok(selection.show(visible).min.z < 0);
  selection.setStyle('edges');
  selection.withAppearance(() => {
    const [wire] = outlines(selection).children;
    assert.equal(wire.geometry.instanceCount, 1);
    assert.equal(wire.geometry.getAttribute('edgeInstance').array[14], -1);
    assert.equal(wire.matrix.elements[12], 3);
  });
  selection.restoreVisibility();
  assert.equal(views.children.length, 0);
  assert.equal(mesh.layers.mask, 1);
  assert.equal(pick(selection, 3, 0)?.instanceId, 0);
});

test('o raycast atravessa a fachada recortada e mantém a identidade IFC do fundo', (t) => {
  const root = new T.Group();
  const front = new T.Mesh(geometry([[0, 0]]), material());
  const inside = new T.Mesh(geometry([[0, 0]]), material());
  front.position.z = 2;
  inside.position.z = -2;
  root.add(front, inside);
  const cut = new InspectionSection(new T.Box3(new T.Vector3(-1, -1, -2), new T.Vector3(1, 1, 2)));
  const selection = new InspectionSelection(root, new Map([
    [front, Uint32Array.of(0, 17)], [inside, Uint32Array.of(0, 28)],
  ]));
  t.after(() => selection.dispose());
  assert.equal(selection.pick(0, 0, camera, cut.plane)?.expressId, 17);
  cut.select('z');
  assert.equal(selection.pick(0, 0, camera, cut.plane)?.expressId, 28);
  cut.invert();
  assert.equal(selection.pick(0, 0, camera, cut.plane)?.expressId, 17);
  cut.clear();
  assert.equal(selection.pick(0, 0, camera, cut.plane)?.expressId, 17);
});

test('no GLB a parte visível do mesmo triângulo continua selecionável', (t) => {
  const root = new T.Group();
  const part = new T.Mesh(geometry([[0, 0]]), material());
  root.add(part);
  const cut = new InspectionSection(new T.Box3(new T.Vector3(-1, -1, -1), new T.Vector3(1, 1, 1)));
  cut.select('y');
  const selection = new InspectionSelection(root);
  t.after(() => selection.dispose());
  assert.equal(selection.pick(0, 0.02, camera, cut.plane), null);
  assert.equal(selection.pick(0, -0.02, camera, cut.plane)?.mesh, part);
  cut.invert();
  assert.equal(selection.pick(0, 0.02, camera, cut.plane)?.mesh, part);
  assert.equal(selection.pick(0, -0.02, camera, cut.plane), null);
});
