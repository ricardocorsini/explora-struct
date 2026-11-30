import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { after, before, test } from 'node:test';
import { chromium } from 'playwright';
import { BoxGeometry } from 'three';

const root = fileURLToPath(new URL('../../', import.meta.url));
const pavilion = fileURLToPath(new URL('../../public/modelos/pavilhao-de-concreto.ifc', import.meta.url));
const prefix = 'explorastruct:';
let server, browser, address;

before(async () => {
  server = spawn(process.execPath, ['scripts/serve.mjs'], {
    cwd: root, env: { ...process.env, VAO_PORT: '0' }, stdio: ['ignore', 'pipe', 'pipe'],
  });
  address = await new Promise((resolve, reject) => {
    let log = '';
    const timeout = setTimeout(() => reject(Error('O servidor não iniciou. Rode npm run build. ' + log)), 10000);
    server.stdout.on('data', (data) => {
      log += data;
      const url = log.match(/http:\/\/127\.0\.0\.1:\d+\//)?.[0];
      if (url) { clearTimeout(timeout); resolve(url); }
    });
    server.stderr.on('data', (data) => { log += data; });
    server.once('error', (err) => { clearTimeout(timeout); reject(err); });
    server.once('exit', () => { clearTimeout(timeout); reject(Error(log)); });
  });
  browser = await chromium.launch({
    executablePath: process.env.EXPLORA_CHROMIUM || undefined,
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-dev-shm-usage'],
  });
});
after(async () => {
  try {
    await browser?.close();
  } finally {
    server?.kill();
  }
});

const button = (page, name) => page.getByRole('button', { name, exact: true });
const physicsRequest = (path) => /\/assets\/(?:physics|navigation|recast-navigation\.wasm-compat|play-runtime)-/.test(path);
const entries = (page, key) => page.evaluate((name) =>
  performance.getEntriesByName(name).map(({ startTime, duration, detail }) => ({ startTime, duration, detail })),
prefix + key);
async function openPage(t, prepare) {
  const page = await browser.newPage({ viewport: { width: 1120, height: 720 } });
  t.after(() => page.close());
  page.setDefaultTimeout(25000);
  const requests = [], errors = [];
  page.on('request', (request) => { requests.push(new URL(request.url()).pathname); });
  page.on('pageerror', (err) => { errors.push(err.message); });
  page.on('console', (message) => {
    if (message.type() === 'error' && /THREE\.WebGLProgram|Shader Error/i.test(message.text()))
      errors.push(message.text());
  });
  await prepare?.(page);
  await page.goto(address);
  await button(page, 'Jogar').waitFor();
  return { page, requests, errors };
}
async function importFile(page, file) {
  await page.locator('input[type=file]').setInputFiles(file);
  await page.waitForFunction(() => Array.from(document.querySelectorAll('button')).some(
    (b) => b.textContent.trim() === 'Abrir para inspeção' && !b.disabled,
  ));
}
async function firstInspection(page) {
  await button(page, 'Abrir para inspeção').click();
  await page.locator('main.inspecting canvas').waitFor();
  await page.waitForFunction(() => performance.getEntriesByName('explorastruct:inspection-first-frame').length > 0);
  const timer = (await entries(page, 'time-to-inspection')).at(-1);
  assert.ok(timer.duration > 0);
  return timer;
}
async function checkCold(page, requests) {
  assert.equal((await entries(page, 'physics-preparation-start')).length, 0);
  assert.deepEqual(requests.filter(physicsRequest), []);
}
function wallData() {
  const positions = Buffer.alloc(4 * 3 * 4), indices = Buffer.alloc(6 * 2);
  [-2, 0, 0, 2, 0, 0, 2, 4, 0, -2, 4, 0].forEach((v, i) => positions.writeFloatLE(v, i * 4));
  [0, 1, 2, 0, 2, 3].forEach((v, i) => indices.writeUInt16LE(v, i * 2));
  const binary = Buffer.concat([positions, indices]);
  const doc = {
    asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0, name: 'Parede sem piso' }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1, material: 0 }] }],
    materials: [{ doubleSided: true }], buffers: [{ byteLength: binary.length }],
    bufferViews: [
      { buffer: 0, byteOffset: 0, byteLength: positions.length, target: 34962 },
      { buffer: 0, byteOffset: positions.length, byteLength: indices.length, target: 34963 },
    ],
    accessors: [
      { bufferView: 0, count: 4, componentType: 5126, type: 'VEC3', min: [-2, 0, 0], max: [2, 4, 0] },
      { bufferView: 1, count: 6, componentType: 5123, type: 'SCALAR' },
    ],
  };
  return { doc, binary };
}
function glbPayload(name, doc, binary) {
  const json = Buffer.from(JSON.stringify(doc)), padding = Buffer.alloc((4 - json.length % 4) % 4, 32);
  const header = Buffer.alloc(20), chunk = Buffer.alloc(8);
  [0x46546c67, 2, 28 + json.length + padding.length + binary.length,
    json.length + padding.length, 0x4e4f534a].forEach((value, i) => header.writeUInt32LE(value, i * 4));
  chunk.writeUInt32LE(binary.length, 0);
  chunk.writeUInt32LE(0x004e4942, 4);
  return { name, mimeType: 'model/gltf-binary', buffer: Buffer.concat([header, json, padding, chunk, binary]) };
}
function wallWithoutFloor() {
  const { doc, binary } = wallData();
  return glbPayload('parede-sem-piso.glb', doc, binary);
}
function facadeAndInterior(instanced = false) {
  const { doc, binary } = wallData();
  doc.nodes = [
    { mesh: 0, name: 'Fachada', translation: [0, 0, 2] },
    { mesh: 1, name: 'Painel interior', translation: [0, 0, -2] },
    { mesh: 0, name: 'Peça lateral', translation: [3.5, 0, 4], scale: [0.1, 0.1, 0.1] },
  ];
  doc.scenes[0].nodes = [0, 1, 2];
  doc.meshes.push({ primitives: [{ ...doc.meshes[0].primitives[0], material: 1 }] });
  doc.materials = [[0.85, 0.12, 0.08, 1], [0.06, 0.42, 0.86, 1]].map((baseColorFactor) => ({
    doubleSided: true, pbrMetallicRoughness: { baseColorFactor, roughnessFactor: 1, metallicFactor: 0 },
  }));
  if (!instanced) return glbPayload('fachada-e-interior.glb', doc, binary);
  const translations = Buffer.alloc(2 * 3 * 4);
  [-3, 0, 0, 3, 0, 0].forEach((value, i) => translations.writeFloatLE(value, i * 4));
  doc.extensionsUsed = ['EXT_mesh_gpu_instancing'];
  doc.nodes[2].extensions = { EXT_mesh_gpu_instancing: { attributes: { TRANSLATION: doc.accessors.length } } };
  doc.accessors.push({ bufferView: doc.bufferViews.length, componentType: 5126, count: 2, type: 'VEC3' });
  doc.bufferViews.push({ buffer: 0, byteOffset: binary.length, byteLength: translations.length });
  doc.buffers[0].byteLength += translations.length;
  return glbPayload('fachada-e-interior-instanciado.glb', doc, Buffer.concat([binary, translations]));
}
function beamClearance() {
  const shape = new BoxGeometry(1, 1, 1);
  const positions = Buffer.from(shape.getAttribute('position').array.buffer);
  const normals = Buffer.from(shape.getAttribute('normal').array.buffer);
  const indices = Buffer.from(shape.index.array.buffer);
  const binary = Buffer.concat([positions, normals, indices]);
  const doc = {
    asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0, 1] }],
    nodes: [
      { name: 'Piso do ensaio', mesh: 0, scale: [600, 20, 200], translation: [0, 10, 0] },
      { name: 'Viga do ensaio', mesh: 0, scale: [400, 20, 200], translation: [0, 330, 0] },
    ],
    meshes: [{ primitives: [{ attributes: { POSITION: 0, NORMAL: 1 }, indices: 2, material: 0 }] }],
    materials: [{ doubleSided: true, pbrMetallicRoughness: { baseColorFactor: [0.47, 0.59, 0.57, 1] } }],
    buffers: [{ byteLength: binary.length }],
    bufferViews: [
      { buffer: 0, byteOffset: 0, byteLength: positions.length, target: 34962 },
      { buffer: 0, byteOffset: positions.length, byteLength: normals.length, target: 34962 },
      { buffer: 0, byteOffset: positions.length + normals.length, byteLength: indices.length, target: 34963 },
    ],
    accessors: [
      { bufferView: 0, componentType: 5126, count: 24, type: 'VEC3', min: [-0.5, -0.5, -0.5], max: [0.5, 0.5, 0.5] },
      { bufferView: 1, componentType: 5126, count: 24, type: 'VEC3' },
      { bufferView: 2, componentType: 5123, count: 36, type: 'SCALAR' },
    ],
  };
  shape.dispose();
  return glbPayload('ensaio-altura-livre-cm.glb', doc, binary);
}
function pavilionWithClearStair() {
  const source = readFileSync(pavilion, 'utf8')
    // A galeria começa no último degrau, deixando a escada livre de laje e vigas acima.
    .replace(/^#93=IFCCARTESIANPOINTLIST2D.*$/m,
      '#93=IFCCARTESIANPOINTLIST2D(((7630.,0.),(7630.,8000.),(12000.,8000.),(12000.,0.),(7630.,0.)));')
    .replace(/^#(?:245|264)=IFCBEAM.*;\r?\n/gm, '')
    .replace(/,#(?:245|264)(?=[,)])/g, '');
  return { name: 'pavilhao-escada-livre.ifc', mimeType: 'application/x-step', buffer: Buffer.from(source) };
}
const pieceCard = (page) => page.getByRole('complementary', { name: 'Ficha da peça' });
const cutSlider = (page) => page.getByRole('slider', { name: 'Posição do corte' });
const inspectionCanvas = (page) => page.locator('main.inspecting .viewport canvas');
const ifcBrowser = (page) => page.getByRole('complementary', { name: 'Pavimentos e categorias IFC' });
const ifcFloor = (page) => ifcBrowser(page).getByLabel('Pavimento IFC', { exact: true });
const ifcCategory = (page) => ifcBrowser(page).getByLabel('Categoria IFC', { exact: true });
const ifcSearch = (page) => ifcBrowser(page).getByRole('searchbox');
const storeyWalk = (page) => button(ifcBrowser(page), 'Começar passeio neste pavimento');
const opacitySlider = (page) => page.getByRole('slider', { name: 'Opacidade do modelo' });
const measurePanel = (page) => page.getByRole('complementary', { name: 'Medição', exact: true });
const measureResult = (page, id = 1) => measurePanel(page).getByRole('article', { name: 'Medida ' + id });
const previewKind = (page, kind) => page.locator('.measure-hover[data-snap=' + kind + ']');
const minimap = (page) => page.getByRole('region', { name: 'Minimapa', exact: true });
const mapLevel = (page) => minimap(page).getByLabel('Pavimento do minimapa', { exact: true });
const mapMarker = (page) => minimap(page).locator('.minimap-track');
const mapPick = (page) => button(minimap(page), 'Marcar ponto de partida na planta');
const mapWalk = (page) => button(minimap(page), 'Começar passeio aqui');
const viewsPanel = (page) => page.getByRole('complementary', { name: 'Vistas salvas', exact: true });
const openSaved = (page, name) => button(viewsPanel(page), 'Restaurar vista ' + name);
const viewNote = (page) => viewsPanel(page).getByRole('region', { name: 'Apontamento da vista' });
const paint = (page) => page.evaluate(() => new Promise((resolve) =>
  requestAnimationFrame(() => requestAnimationFrame(resolve))));
async function selectAt(page, x, y) {
  await paint(page);
  const box = await inspectionCanvas(page).boundingBox();
  await page.mouse.click(box.x + box.width * x, box.y + box.height * y);
}
async function expectPiece(page, name) {
  await pieceCard(page).getByRole('heading', { name, exact: true }).waitFor();
}
async function moveCutTo(slider, ratio) {
  const box = await slider.boundingBox();
  await slider.click({ position: { x: box.width * ratio, y: box.height / 2 } });
}
async function canvasImage(page) {
  await paint(page);
  return inspectionCanvas(page).screenshot();
}
async function saveNamedView(page, name, annotation) {
  const panel = viewsPanel(page);
  await button(panel, 'Nova vista').click();
  await panel.getByLabel('Nome da vista', { exact: true }).fill(name);
  if (annotation) await panel.getByLabel('Apontamento opcional').fill(annotation);
  await button(panel, 'Salvar vista').click();
  await openSaved(page, name).waitFor();
}
async function orthoCoords(page, width, height) {
  await paint(page);
  const rect = await inspectionCanvas(page).boundingBox();
  const scale = Math.min(rect.width / width, rect.height / height) / 1.19;
  return (x, y, dx = 0, dy = 0) => ({
    x: rect.x + rect.width / 2 + x * scale + dx,
    y: rect.y + rect.height / 2 - y * scale + dy,
  });
}
async function markAt(page, { x, y }, kind) {
  await page.mouse.move(x, y);
  await previewKind(page, kind).waitFor({ state: 'visible' });
  await page.mouse.click(x, y);
}
async function pointOnMap(page, width, depth, x, z) {
  const map = mapPick(page);
  const rect = await map.boundingBox();
  // Mesma referência em todos os pavimentos, centrada no contorno geral.
  const scale = Math.min(262 / width, 158 / depth);
  await map.click({ position: { x: (144 + x * scale) * rect.width / 288, y: (92 + z * scale) * rect.height / 184 } });
}
async function turnPilot(page, bearing) {
  const current = Number(await mapMarker(page).getAttribute('data-bearing'));
  const delta = ((bearing - current + 540) % 360 - 180) * Math.PI / 180;
  await page.evaluate(async (pixels) => {
    await new Promise((resolve) => setTimeout(resolve, 155)); // intervalo de proteção do pointer lock
    const scene = document.querySelector('.viewport canvas'), pointerId = 97;
    scene.dispatchEvent(new PointerEvent('pointerdown', { pointerId, clientX: 0, clientY: 0, button: 0 }));
    let x = 0, remaining = Math.round(pixels);
    while (remaining) {
      const step = Math.max(-100, Math.min(100, remaining));
      x += step;
      remaining -= step;
      window.dispatchEvent(new PointerEvent('pointermove', { pointerId, clientX: x, clientY: 0, movementX: step }));
    }
    window.dispatchEvent(new PointerEvent('pointerup', { pointerId, button: 0 }));
  }, delta / 0.003);
  await page.waitForFunction((angle) => {
    const marker = document.querySelector('.minimap-track');
    return marker && Math.abs(Number(marker.dataset.bearing) - angle) <= 1;
  }, bearing);
}

test('o IFC do pavilhão aparece antes da física e entra no Passeio com escala e piso válidos', async (t) => {
  const { page, requests, errors } = await openPage(t);
  await importFile(page, pavilion);
  await page.getByText('12,00 m', { exact: true }).waitFor();
  await page.getByText('8,00 m', { exact: true }).waitFor();
  const scene = await firstInspection(page);
  await checkCold(page, requests);
  const startIntent = await page.evaluate(() => performance.now());
  await button(page, 'Passeio a pé').click();
  await page.locator('main.playing .hud-top').waitFor();
  const kickoff = (await entries(page, 'physics-preparation-start')).at(-1);
  const ready = (await entries(page, 'physics-ready')).at(-1);
  const importStart = (await entries(page, 'model-import-start')).at(-1);
  assert.ok(kickoff.startTime >= startIntent && kickoff.startTime > scene.startTime + scene.duration);
  assert.deepEqual(kickoff.detail, { mode: 'tour', metres: 0.001 });
  assert.equal(ready.detail.metres, 0.001);
  assert.equal(ready.detail.spawn.length, 3);
  const [x, y, z] = ready.detail.spawn;
  assert.ok(Math.abs(x) < 6 && y >= 0 && y < 0.5 && Math.abs(z) < 4, 'início no piso do térreo');
  assert.equal((await entries(page, 'model-import-start')).length, 1);
  assert.equal(requests.filter((path) => /\/assets\/ifc\.worker-/.test(path)).length, 1);
  assert.ok(requests.some((path) => /\/assets\/physics-/.test(path)));
  assert.ok(requests.some((path) => /\/assets\/navigation-/.test(path)));
  await page.keyboard.press('i');
  await button(page, 'Voltar ao personagem').waitFor();
  assert.deepEqual(errors, []);
  t.diagnostic(`IFC · seleção do arquivo até o quadro ${(scene.startTime + scene.duration - importStart.startTime).toFixed(1)} ms · confirmação até o quadro ${scene.duration.toFixed(1)} ms · física ${(ready.startTime - kickoff.startTime).toFixed(1)} ms, iniciada depois do clique em Passeio a pé · início [${[x, y, z].map(v => v.toFixed(3)).join(', ')}] m`);
});

test('um GLB sem piso continua renderizado e orbitável após a tentativa de caminhar', async (t) => {
  const { page, requests, errors } = await openPage(t);
  await importFile(page, wallWithoutFloor());
  const scene = await firstInspection(page);
  await checkCold(page, requests);
  await button(page, 'Passeio a pé').click();
  await page.getByRole('alert').getByText(/Nenhum piso tem espaço livre/).waitFor();
  await button(page, 'Abrir outro modelo').waitFor();
  const canvas = page.locator('main.inspecting canvas');
  const before = await canvas.screenshot();
  const { x, y, width, height } = await canvas.boundingBox();
  await page.mouse.move(x + width / 2, y + height / 2);
  await page.mouse.down();
  await page.mouse.move(x + width / 2 + 115, y + height / 2 + 30, { steps: 5 });
  await page.mouse.up();
  assert.ok(!before.equals(await canvas.screenshot()), 'arrastar deve mudar a vista depois da falha');
  await button(page, 'Ajustar unidade').click();
  await button(page, 'Centímetros (cm)').click();
  await page.getByText('0,04 m', { exact: true }).first().waitFor();
  await button(page, 'Aplicar unidade').click();
  await canvas.waitFor();
  assert.equal((await entries(page, 'model-import-start')).length, 1);
  assert.equal((await entries(page, 'physics-ready')).length, 0);
  const kickoff = (await entries(page, 'physics-preparation-start')).at(-1);
  assert.ok(kickoff.startTime > scene.startTime + scene.duration);
  assert.deepEqual(errors, []);
  t.diagnostic(`GLB sem piso · confirmação até o quadro ${scene.duration.toFixed(1)} ms · física só na tentativa de Passeio a pé`);
});

test('a árvore IFC filtra lajes da Galeria, seleciona por GlobalId e inicia o Passeio no piso escolhido', async (t) => {
  const { page, requests, errors } = await openPage(t);
  await importFile(page, pavilion);
  await firstInspection(page);
  await button(page, 'Pavimentos IFC').click();
  await ifcFloor(page).selectOption({ label: 'Galeria' });
  await ifcCategory(page).selectOption('IfcSlab');
  const search = ifcSearch(page);
  await search.fill('laje da galeriX');
  await search.press('End');
  await search.press('ArrowLeft');
  await search.press('Delete');
  await search.press('a');
  assert.equal(await search.inputValue(), 'laje da galeria');
  await search.fill('0g7SjnhIHF6RUnTr$dOQ2P');
  const slab = ifcBrowser(page).getByRole('button', { name: /Laje da galeria/ });
  await slab.click();
  await expectPiece(page, 'Laje da galeria');
  await pieceCard(page).getByText('Galeria', { exact: true }).waitFor();
  assert.equal(await slab.getAttribute('aria-pressed'), 'true');
  assert.equal(await ifcBrowser(page).getByRole('button', { name: /Laje do térreo/ }).count(), 0);
  await checkCold(page, requests);

  await storeyWalk(page).click();
  await page.locator('main.playing .hud-top').waitFor();
  const gallery = (await entries(page, 'ifc-storey-spawn')).at(-1).detail;
  assert.equal(gallery.storeyId, 24);
  assert.ok(Math.abs(gallery.spawn[1] - 3.422) < 0.02, 'deve começar na laje superior, em metros');
  assert.deepEqual((await entries(page, 'physics-ready')).at(-1).detail.spawn, gallery.spawn);

  await page.keyboard.press('i');
  await button(page, 'Voltar ao personagem').waitFor();
  await button(page, 'Pavimentos IFC').click();
  await ifcFloor(page).selectOption({ label: 'Térreo' });
  await ifcCategory(page).selectOption('IfcColumn');
  await storeyWalk(page).click();
  await page.locator('main.playing .hud-top').waitFor();
  const ground = (await entries(page, 'ifc-storey-spawn')).at(-1).detail;
  assert.equal(ground.storeyId, 22);
  assert.ok(ground.spawn[1] >= 0 && ground.spawn[1] < 0.5, 'filtro de pilares não remove a laje da física');
  assert.equal((await entries(page, 'physics-ready')).length, 1);
  assert.equal((await entries(page, 'model-import-start')).length, 1);
  assert.deepEqual(errors, []);
  t.diagnostic(`Pavilhão · Galeria y=${gallery.spawn[1].toFixed(3)} m · Térreo y=${ground.spawn[1].toFixed(3)} m · física e modelo reaproveitados`);
});

test('peça sem vínculo fica em Sem pavimento e não vira piso de outro andar', async (t) => {
  const { page, errors } = await openPage(t);
  const source = readFileSync(pavilion, 'utf8').replace(/^#(?:64|87)=.*;\r?\n/gm, '');
  await importFile(page, { name: 'pavilhao-sem-pavimentos.ifc', mimeType: 'application/x-step', buffer: Buffer.from(source) });
  await firstInspection(page);
  await button(page, 'Pavimentos IFC').click();
  await ifcFloor(page).selectOption({ label: 'Galeria' });
  await storeyWalk(page).click();
  await page.getByRole('alert').getByText(/Galeria.*não tem um piso associado/).waitFor();
  await inspectionCanvas(page).waitFor();
  assert.equal((await entries(page, 'ifc-storey-spawn')).length, 0);
  await ifcFloor(page).selectOption({ label: 'Sem pavimento' });
  await ifcSearch(page).fill('laje da galeria');
  await ifcBrowser(page).getByRole('button', { name: /Laje da galeria/ }).click();
  await expectPiece(page, 'Laje da galeria');
  await pieceCard(page).getByText('Sem pavimento', { exact: true }).waitFor();
  assert.equal(await storeyWalk(page).count(), 0);
  assert.deepEqual(errors, []);
});

test('os quatro estilos do IFC preservam a laje selecionada, o filtro e o plano de corte', async (t) => {
  const { page, requests, errors } = await openPage(t);
  await importFile(page, pavilion);
  await firstInspection(page);
  await button(page, 'Pavimentos IFC').click();
  await ifcFloor(page).selectOption({ label: 'Galeria' });
  await ifcCategory(page).selectOption('IfcSlab');
  const slab = ifcBrowser(page).getByRole('button', { name: /Laje da galeria/ });
  await slab.click();
  await expectPiece(page, 'Laje da galeria');
  const beforeCut = await canvasImage(page);
  await button(page, 'Vertical Z').click();
  await expectPiece(page, 'Laje da galeria');
  const cutValue = await cutSlider(page).getAttribute('aria-valuetext');
  const original = await canvasImage(page);
  assert.ok(!beforeCut.equals(original), 'a geometria sofreu um corte visível na tela');
  const frames = [original];
  for (const style of ['Arestas', 'Cores por classe IFC', 'Transparência', 'Materiais originais']) {
    await button(page, style).click();
    assert.equal(await button(page, style).getAttribute('aria-pressed'), 'true');
    assert.equal(await ifcFloor(page).inputValue(), '24');
    assert.equal(await ifcCategory(page).inputValue(), 'IfcSlab');
    assert.equal(await slab.getAttribute('aria-pressed'), 'true');
    await expectPiece(page, 'Laje da galeria');
    assert.equal(await cutSlider(page).getAttribute('aria-valuetext'), cutValue);
    if (style === 'Cores por classe IFC') {
      const legend = page.getByText('Legenda IFC', { exact: true });
      await legend.click();
      await page.getByRole('list', { name: 'Cores das classes IFC' }).getByText('Lajes · IfcSlab').waitFor();
      await legend.click();
    }
    const next = await canvasImage(page);
    if (style === 'Materiais originais') assert.ok(original.equals(next), 'os materiais originais devem voltar sem alterar a vista');
    else {
      assert.ok(frames.every((image) => !image.equals(next)), 'o estilo deve mudar o quadro, não só o botão');
      frames.push(next);
    }
  }
  await checkCold(page, requests);
  assert.deepEqual(errors, []);
});

test('GLB mantém as instâncias, ajusta a transparência e recupera a imagem dos materiais originais', async (t) => {
  const { page, errors } = await openPage(t);
  await importFile(page, facadeAndInterior(true));
  await firstInspection(page);
  assert.equal(await button(page, 'Cores por classe IFC').isDisabled(), true);
  await button(page, 'Frontal').click();
  await selectAt(page, 0.5, 0.5);
  await expectPiece(page, 'Fachada');
  const original = await canvasImage(page);
  await button(page, 'Arestas').click();
  assert.ok(!original.equals(await canvasImage(page)), 'arestas visíveis no GLB');
  await expectPiece(page, 'Fachada');
  await button(page, 'Transparência').click();
  const slider = opacitySlider(page);
  const first = await canvasImage(page);
  await slider.press('ArrowLeft');
  assert.equal(await slider.inputValue(), '44');
  await slider.press('Home');
  assert.equal(await slider.getAttribute('aria-valuetext'), '15%');
  assert.ok(!first.equals(await canvasImage(page)), 'a mudança de opacidade aparece no cenário');
  await expectPiece(page, 'Fachada');
  await slider.press('End');
  assert.equal(await slider.getAttribute('aria-valuetext'), '100%');
  assert.ok(original.equals(await canvasImage(page)));
  await button(page, 'Materiais originais').click();
  assert.ok(original.equals(await canvasImage(page)));
  // Reabrir a inspeção não carrega o estilo da sessão anterior.
  await button(page, 'Arestas').click();
  await button(page, 'Voltar ao menu').click();
  await button(page, 'Inspecionar modelo').click();
  assert.equal(await button(page, 'Materiais originais').getAttribute('aria-pressed'), 'true');
  assert.deepEqual(errors, []);
});

test('mede 12 m na laje IFC em planta, confirma vértices e converte em cm e mm', async (t) => {
  const { page, requests, errors } = await openPage(t);
  await importFile(page, pavilion);
  await page.getByText('12,00 m', { exact: true }).waitFor();
  await firstInspection(page);
  await button(page, 'Planta').click();
  await button(page, 'Pavimentos IFC').click();
  await ifcFloor(page).selectOption({ label: 'Galeria' });
  await ifcCategory(page).selectOption('IfcSlab');
  await button(page, 'Medir').click();
  const panel = measurePanel(page);
  await panel.getByText('Marque o primeiro ponto.').waitFor();
  const cord = await orthoCoords(page, 12, 8);
  await markAt(page, cord(-6, 4, 5, 4), 'vertex');
  await panel.getByText('Marque o segundo ponto.').waitFor();
  await page.keyboard.press('Escape');
  await panel.getByText('Marque o primeiro ponto.').waitFor();
  assert.equal(await measureResult(page).count(), 0);
  await markAt(page, cord(-6, 4, 5, 4), 'vertex');
  await markAt(page, cord(6, 4, -5, 4), 'vertex');
  const result = measureResult(page);
  await result.waitFor();
  assert.deepEqual(await result.locator('dd').allTextContents(), ['12 m', '12 m', '0 m']);
  await button(panel, 'cm').click();
  assert.deepEqual(await result.locator('dd').allTextContents(), ['1.200 cm', '1.200 cm', '0 cm']);
  await button(panel, 'mm').click();
  assert.deepEqual(await result.locator('dd').allTextContents(), ['12.000 mm', '12.000 mm', '0 mm']);
  await checkCold(page, requests);
  assert.deepEqual(errors, []);
  t.diagnostic('Laje da Galeria · 12 m = 1.200 cm = 12.000 mm · largura declarada de 12000 mm');
});

test('mede altura livre sob uma viga GLB em centímetros, com encaixe nas arestas e remoção', async (t) => {
  const { page, errors } = await openPage(t);
  await importFile(page, beamClearance());
  await button(page, 'Centímetros (cm)').click();
  await page.getByText('6,00 m', { exact: true }).waitFor();
  await firstInspection(page);
  await button(page, 'Frontal').click();
  await button(page, 'Medir').click();
  const cord = await orthoCoords(page, 6, 3.4);
  // Inicia alguns pixels no vão para exigir encaixe real fora da face.
  await markAt(page, cord(0, -1.5, 0, -5), 'edge');
  await markAt(page, cord(0, 1.5, 0, 5), 'edge');
  const result = measureResult(page);
  await result.waitFor();
  assert.deepEqual(await result.locator('dd').allTextContents(), ['3 m', '0 m', '+3 m']);
  await page.locator('.measure-completed').waitFor({ state: 'visible' });
  await button(measurePanel(page), 'Remover medida 1').click();
  await result.waitFor({ state: 'detached' });
  await page.locator('.measure-completed').waitFor({ state: 'detached' });
  assert.deepEqual(errors, []);
  t.diagnostic('GLB em cm · 320 cm sob a viga menos 20 cm no topo do piso = 3 m de altura livre');
});

test('o minimapa IFC enquadra a Galeria, rejeita o vazio e inicia o Passeio no ponto marcado', async (t) => {
  const { page, requests, errors } = await openPage(t);
  await importFile(page, pavilion);
  await firstInspection(page);
  await button(page, 'Minimapa').click();
  await mapLevel(page).selectOption({ label: 'Galeria' });
  await minimap(page).getByText('3,40 m', { exact: true }).waitFor();
  await button(minimap(page), 'Enquadrar no visualizador').click();
  assert.equal(await button(page, 'Planta').getAttribute('aria-pressed'), 'true');
  await minimap(page).getByRole('img', { name: 'Vista superior de Galeria' }).waitFor();
  await checkCold(page, requests);
  await mapPick(page).click({ position: { x: 2, y: 2 } });
  await mapWalk(page).click();
  await page.getByRole('alert').getByText(/ponto marcado não tem piso caminhável/).waitFor();
  await inspectionCanvas(page).waitFor();
  assert.equal((await entries(page, 'minimap-spawn')).length, 0);
  await pointOnMap(page, 12, 8, -2, -2);
  await mapWalk(page).click();
  await page.locator('main.playing').waitFor();
  await minimap(page).getByRole('heading', { name: 'Galeria' }).waitFor();
  await mapMarker(page).waitFor();
  const detail = (await entries(page, 'minimap-spawn')).at(-1).detail;
  assert.equal(detail.storeyId, 24);
  assert.ok(Math.abs(detail.spawn[0] + 2) < .12 && Math.abs(detail.spawn[2] + 2) < .12);
  assert.ok(Math.abs(detail.spawn[1] - 3.422) < .02);
  await page.keyboard.press('m');
  await minimap(page).waitFor({ state: 'detached' });
  await page.keyboard.press('m');
  await mapMarker(page).waitFor();
  assert.deepEqual(errors, []);
});

test('o piloto sobe a escada IFC e o minimapa acompanha posição, direção e pavimento', async (t) => {
  const { page, errors } = await openPage(t);
  await importFile(page, pavilionWithClearStair());
  await firstInspection(page);
  await page.keyboard.press('m');
  await mapLevel(page).selectOption({ label: 'Térreo' });
  await pointOnMap(page, 12, 8, -4.6, 0.04);
  await mapWalk(page).click();
  await page.locator('main.playing').waitFor();
  await minimap(page).getByRole('heading', { name: 'Térreo' }).waitFor();
  await mapMarker(page).waitFor();
  const x0 = Number(await mapMarker(page).getAttribute('data-x'));
  const before = await mapMarker(page).getAttribute('transform');
  await turnPilot(page, 90);
  assert.notEqual(await mapMarker(page).getAttribute('transform'), before);
  await page.keyboard.down('w');
  try {
    await page.waitForFunction(() => {
      const marker = document.querySelector('.minimap-track');
      return document.querySelector('.minimap-heading h3')?.textContent === 'Galeria' &&
        marker && Number(marker.dataset.x) > 1.74;
    }, undefined, { timeout: 14000 });
  } finally {
    await page.keyboard.up('w');
  }
  const x1 = Number(await mapMarker(page).getAttribute('data-x'));
  assert.ok(x1 - x0 > 6, 'o piloto percorre fisicamente a escada');
  assert.ok(Math.abs(Number(await mapMarker(page).getAttribute('data-z'))) < 0.45);
  assert.ok(Math.abs(Number(await mapMarker(page).getAttribute('data-bearing')) - 90) <= 1);
  assert.equal((await entries(page, 'minimap-spawn')).length, 1, 'não houve um segundo início na Galeria');
  assert.deepEqual(errors, []);
  t.diagnostic(`IFC · Térreo → Galeria por movimento do piloto · x de ${x0.toFixed(2)} para ${x1.toFixed(2)} m · rumo 90°`);
});

test('o minimapa do GLB mostra o contorno geral e as alturas do modelo e do piloto', async (t) => {
  const { page, errors } = await openPage(t);
  await importFile(page, beamClearance());
  await button(page, 'Centímetros (cm)').click();
  await firstInspection(page);
  await button(page, 'Minimapa').click();
  await minimap(page).getByRole('heading', { name: 'Planta geral' }).waitFor();
  await minimap(page).getByText('3,40 m', { exact: true }).waitFor();
  assert.equal(await mapLevel(page).count(), 0);
  await page.waitForFunction(() =>
    document.querySelector('.minimap-plan canvas')?.getContext('2d').getImageData(144, 92, 1, 1).data[3] > 0);
  await pointOnMap(page, 6, 2, 2.6, 0);
  await mapWalk(page).click();
  await page.locator('main.playing').waitFor();
  await minimap(page).getByRole('heading', { name: 'Planta geral' }).waitFor();
  await mapMarker(page).waitFor();
  const reading = minimap(page).locator('.minimap-reading').getByText(/^Piloto/);
  await reading.waitFor();
  assert.match(await reading.textContent(), /Piloto\s*0,\d{2} m/);
  const { spawn } = (await entries(page, 'minimap-spawn')).at(-1).detail;
  assert.ok(Math.abs(spawn[0] - 2.6) < .12 && Math.abs(spawn[1] - .222) < .02);
  assert.deepEqual(errors, []);
});

test('as vistas do Térreo e da Galeria voltam com câmera, corte, máscara e apontamentos após renomear o IFC', async (t) => {
  const { page, errors } = await openPage(t);
  await importFile(page, pavilion);
  await firstInspection(page);
  await button(page, 'Vistas salvas').click();
  await button(page, 'Pavimentos IFC').click();
  await ifcFloor(page).selectOption({ label: 'Térreo' });
  await button(page, 'Planta').click();
  await button(page, 'Horizontal').click();
  await moveCutTo(cutSlider(page), 0.36);
  await ifcSearch(page).fill('P01');
  const column = ifcBrowser(page).getByRole('button', { name: /^P01\b/ });
  await column.click();
  await button(pieceCard(page), 'Ocultar peça').click();
  await ifcSearch(page).fill('Laje do térreo');
  await ifcBrowser(page).getByRole('button', { name: /Laje do térreo/ }).click();
  await expectPiece(page, 'Laje do térreo');
  const lowerCut = await cutSlider(page).getAttribute('aria-valuetext');
  await saveNamedView(page, 'Térreo · visita', 'Verificar a laje de partida.');
  await viewNote(page).getByText('Verificar a laje de partida.', { exact: true }).waitFor();
  await viewNote(page).getByText('GlobalId', { exact: false }).waitFor();
  await button(page, 'Limpar seleção').click();
  await page.getByRole('button', { name: /^Pavimentos IFC/ }).click();
  const lower = await canvasImage(page);

  await page.getByRole('button', { name: /^Pavimentos IFC/ }).click();
  await ifcFloor(page).selectOption({ label: 'Galeria' });
  await ifcCategory(page).selectOption('IfcSlab');
  await page.getByRole('button', { name: /^Pavimentos IFC/ }).click();
  await button(page, 'Restaurar visibilidade').click();
  await button(page, 'Isométrica').click();
  await button(page, 'Vertical Z').click();
  await moveCutTo(cutSlider(page), 0.29);
  await button(page, 'Inverter lado').click();
  await button(page, 'Enquadrar modelo').click();
  await button(page, 'Arestas').click();
  const upperCut = await cutSlider(page).getAttribute('aria-valuetext');
  await button(viewsPanel(page), 'Nova vista').click();
  await viewsPanel(page).getByLabel('Nome da vista', { exact: true }).fill('Galeria · inicial');
  await viewsPanel(page).getByLabel('Apontamento opcional').fill('Conferir a borda da galeria.');
  await button(viewsPanel(page), 'Marcar ponto 3D').click();
  await selectAt(page, .51, .5);
  await viewsPanel(page).getByText('Ponto 3D marcado.', { exact: true }).waitFor();
  await button(viewsPanel(page), 'Salvar vista').click();
  await button(viewsPanel(page), 'Renomear vista Galeria · inicial').click();
  await viewsPanel(page).getByLabel('Novo nome da vista').fill('Galeria · revisão');
  await button(viewsPanel(page), 'Confirmar nome').click();
  const upper = await canvasImage(page);
  assert.ok(!upper.equals(lower));

  await page.reload();
  await button(page, 'Jogar').waitFor();
  await importFile(page, { name: 'pavilhao-renomeado.ifc', mimeType: 'application/x-step', buffer: readFileSync(pavilion) });
  await firstInspection(page);
  await button(page, 'Vistas salvas').click();
  await openSaved(page, 'Térreo · visita').click();
  assert.equal(await button(page, 'Planta').getAttribute('aria-pressed'), 'true');
  assert.equal(await cutSlider(page).getAttribute('aria-valuetext'), lowerCut);
  await page.getByText('Há peças ocultas', { exact: true }).waitFor();
  await page.locator('.inspection-note-marker[data-anchor="ifc"]').waitFor();
  assert.ok(lower.equals(await canvasImage(page)), 'a imagem do pavimento inferior é recomposta no mesmo enquadramento');
  await button(viewNote(page), 'Selecionar peça anotada').click();
  await expectPiece(page, 'Laje do térreo');
  await page.getByRole('button', { name: /^Pavimentos IFC/ }).click();
  assert.equal(await ifcFloor(page).inputValue(), '22');
  await ifcSearch(page).fill('P01');
  await column.click();
  await ifcBrowser(page).getByText(/A peça está oculta/).waitFor();
  await page.getByRole('button', { name: /^Pavimentos IFC/ }).click();

  await openSaved(page, 'Galeria · revisão').click();
  assert.equal(await button(page, 'Isométrica').getAttribute('aria-pressed'), 'true');
  assert.equal(await cutSlider(page).getAttribute('aria-valuetext'), upperCut);
  assert.equal(await button(page, 'Arestas').getAttribute('aria-pressed'), 'true');
  await viewNote(page).getByText('Conferir a borda da galeria.', { exact: true }).waitFor();
  await viewNote(page).getByText(/^Ponto 3D/).waitFor();
  await page.locator('.inspection-note-marker[data-anchor="point"]').waitFor();
  assert.ok(upper.equals(await canvasImage(page)), 'a imagem da Galeria também recupera câmera, corte e filtros');
  await button(viewsPanel(page), 'Excluir vista Galeria · revisão').click();
  await openSaved(page, 'Galeria · revisão').waitFor({ state: 'detached' });
  await page.locator('.inspection-note-marker').waitFor({ state: 'hidden' });
  assert.deepEqual(errors, []);
});

test('vistas salvas separam outro conteúdo com o mesmo nome e outras escalas efetivas', async (t) => {
  const { page, errors } = await openPage(t);
  const name = 'modelo-inspecao.ifc', bytes = readFileSync(pavilion);
  const data = (buffer) => ({ name, mimeType: 'application/x-step', buffer });
  await importFile(page, data(bytes));
  await firstInspection(page);
  await button(page, 'Vistas salvas').click();
  await saveNamedView(page, 'Escala declarada');
  const setScale = async (unit) => {
    await button(page, 'Ajustar unidade').click();
    await button(page, unit).click();
    await button(page, 'Aplicar unidade').click();
    await inspectionCanvas(page).waitFor();
    if (!await viewsPanel(page).isVisible()) await button(page, 'Vistas salvas').click();
  };
  await setScale('Milímetros (mm)');
  await openSaved(page, 'Escala declarada').waitFor();
  await setScale('Centímetros (cm)');
  await viewsPanel(page).getByText('Nenhuma vista salva para este conteúdo e escala.').waitFor();
  await saveNamedView(page, 'Escala em cm');
  await setScale('Milímetros (mm)');
  await openSaved(page, 'Escala declarada').waitFor();
  assert.equal(await openSaved(page, 'Escala em cm').count(), 0);
  const other = Buffer.from(bytes.toString('utf8').replace("'Galeria'", "'Outro pavimento'"));
  assert.ok(!other.equals(bytes));
  await importFile(page, data(other));
  await firstInspection(page);
  await button(page, 'Vistas salvas').click();
  await viewsPanel(page).getByText('Nenhuma vista salva para este conteúdo e escala.').waitFor();
  assert.deepEqual(errors, []);
});

test('a Estação Maré mantém a prévia, escolha de personagem e Desafio com física sob demanda', async (t) => {
  const { page, requests, errors } = await openPage(t);
  await page.getByRole('button', { name: /Escolher personagem/ }).click();
  await page.locator('main.pilots').waitFor();
  await page.keyboard.press('Escape');
  await button(page, 'Escolher ponto de partida').click();
  await page.getByRole('heading', { name: 'Escolha uma laje' }).waitFor();
  await checkCold(page, requests);
  await page.keyboard.press('Escape');
  await button(page, 'Desafio').click();
  await button(page, 'Jogar').click();
  await page.getByLabel('Tempo do Desafio').waitFor();
  const kickoff = (await entries(page, 'physics-preparation-start')).at(-1);
  assert.deepEqual(kickoff.detail, { mode: 'game', metres: 1 });
  await page.keyboard.press('m');
  await minimap(page).getByRole('heading', { name: 'Planta geral' }).waitFor();
  await mapMarker(page).waitFor();
  assert.deepEqual(errors, []);
});

test('mover o corte vertical pela fachada expõe e seleciona um painel interior no GLB', async (t) => {
  const { page, requests, errors } = await openPage(t);
  await importFile(page, facadeAndInterior());
  await firstInspection(page);
  await button(page, 'Frontal').click();
  await button(page, 'Vertical Z').click();
  const slider = cutSlider(page);
  await slider.press('End');
  assert.equal(await slider.inputValue(), '1000');
  await slider.press('ArrowLeft');
  assert.equal(await slider.inputValue(), '999');
  await paint(page);
  const facade = await inspectionCanvas(page).screenshot();
  await selectAt(page, 0.5, 0.5);
  await expectPiece(page, 'Fachada');

  await moveCutTo(slider, 0.42);
  assert.ok(Number(await slider.inputValue()) < 600 && Number(await slider.inputValue()) > 250);
  await pieceCard(page).waitFor({ state: 'detached' });
  await paint(page);
  assert.ok(!facade.equals(await inspectionCanvas(page).screenshot()), 'o corte deve aparecer na renderização');
  await selectAt(page, 0.5, 0.5);
  await expectPiece(page, 'Painel interior');

  await button(page, 'Inverter lado').click();
  await pieceCard(page).waitFor({ state: 'detached' });
  await selectAt(page, 0.5, 0.5);
  await expectPiece(page, 'Fachada');
  await button(page, 'Voltar ao menu').click();
  await button(page, 'Inspecionar modelo').click();
  assert.equal(await button(page, 'Vertical Z').getAttribute('aria-pressed'), 'false');
  await button(page, 'Frontal').click();
  await selectAt(page, 0.5, 0.5);
  await expectPiece(page, 'Fachada');
  await checkCold(page, requests);
  assert.deepEqual(errors, []);
});

test('o IFC permite inspecionar os dois lados do corte horizontal e recuperar a imagem completa', async (t) => {
  const { page, errors } = await openPage(t);
  await importFile(page, pavilion);
  await firstInspection(page);
  await button(page, 'Planta').click();
  await paint(page);
  const original = await inspectionCanvas(page).screenshot();
  await selectAt(page, 0.3, 0.48);
  await expectPiece(page, 'Laje da galeria');

  await button(page, 'Horizontal').click();
  await moveCutTo(cutSlider(page), 0.36);
  assert.match(await cutSlider(page).getAttribute('aria-valuetext'), /Abaixo/);
  await pieceCard(page).waitFor({ state: 'detached' });
  await selectAt(page, 0.3, 0.48);
  await expectPiece(page, 'Laje do térreo');

  await button(page, 'Inverter lado').click();
  assert.match(await cutSlider(page).getAttribute('aria-valuetext'), /Acima/);
  await pieceCard(page).waitFor({ state: 'detached' });
  await selectAt(page, 0.3, 0.48);
  await expectPiece(page, 'Laje da galeria');
  await button(page, 'Limpar seleção').click();
  await button(page, 'Desativar corte').click();
  await paint(page);
  assert.ok(original.equals(await inspectionCanvas(page).screenshot()), 'desligar o corte deve restaurar a mesma vista');

  await button(page, 'Horizontal').click();
  await button(page, 'Passeio a pé').click();
  await page.locator('main.playing .hud-top').waitFor();
  await page.keyboard.press('i');
  await button(page, 'Voltar ao personagem').waitFor();
  assert.equal(await button(page, 'Horizontal').getAttribute('aria-pressed'), 'false');
  assert.deepEqual(errors, []);
});

const tutorialHud = page => page.getByRole('region', { name: 'Tutorial da Estação Maré' });
const lesson = (page, name) => tutorialHud(page).getByRole('heading', { name, exact: true });
const jumpWithKeys = async (page, next) => {
  await page.keyboard.down('w');
  await page.keyboard.down('Space');
  try { await lesson(page, next).waitFor({ timeout: 10000 }); }
  finally {
    await page.keyboard.up('w');
    await page.keyboard.up('Space');
  }
};
const challengeHistory = page => page.evaluate(() => Object.fromEntries(Object.keys(localStorage)
  .filter(key => key === 'explorastruct.tentativas.v1' || key.startsWith('explorastruct.recorde.v1.'))
  .map(key => [key, localStorage.getItem(key)])));

test('o tutorial da Estação Maré termina com teclado e mouse, sem gravar uma tentativa', async t => {
  const { page, errors } = await openPage(t);
  const before = await challengeHistory(page);
  await button(page, 'Tutorial da Estação Maré').click();
  await lesson(page, 'Cruze o vão').waitFor();
  await page.locator('.world-marker:not([hidden])').getByText('Plataforma de chegada').waitFor();
  assert.equal(await page.locator('.hud-objectives').count(), 0);
  await jumpWithKeys(page, 'Agarre a borda');
  await jumpWithKeys(page, 'Suba na laje');
  await page.keyboard.press('Space');
  await lesson(page, 'Lance o drone').waitFor();
  await page.keyboard.press('v');
  await lesson(page, 'Recolha o drone').waitFor();
  await page.keyboard.press('v');
  await lesson(page, 'Ative o relé').waitFor();
  await page.mouse.down({ button: 'right' });
  try {
    await page.locator('.crosshair.aim.target').waitFor();
    await page.mouse.down({ button: 'left' });
    try { await page.getByRole('dialog', { name: 'Treino concluído!' }).waitFor(); }
    finally { await page.mouse.up({ button: 'left' }); }
  } finally { await page.mouse.up({ button: 'right' }); }
  assert.deepEqual(await challengeHistory(page), before);
  await button(page, 'Menu principal').click();
  await button(page, 'Tutorial da Estação Maré').click();
  await lesson(page, 'Cruze o vão').waitFor();
  assert.deepEqual(errors, []);
});

async function installPad(page) {
  await page.addInitScript(() => {
    const pad = { id: 'Controle de teste', index: 0, connected: true, mapping: 'standard', axes: [0, 0, 0, 0],
      buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })) };
    Object.defineProperty(navigator, 'getGamepads', { value: () => [pad] });
    window.setTestPad = (pressed, forward) => {
      pad.axes[1] = -forward;
      pad.buttons.forEach((b, i) => { b.pressed = pressed.includes(i); b.value = b.pressed ? 1 : 0; });
    };
  });
}
async function padState(page, pressed = [], forward = 0) {
  await page.evaluate(([buttons, strength]) => window.setTestPad(buttons, strength), [pressed, forward]);
  await paint(page);
}

test('o tutorial funciona com controle e troca as dicas ao usar o teclado no meio do treino', async t => {
  const { page, errors } = await openPage(t, installPad);
  const padPress = async button => { await padState(page, [button]); await padState(page); };
  const padJump = async next => {
    await padState(page, [0], 1);
    try { await lesson(page, next).waitFor({ timeout: 10000 }); }
    finally { await padState(page); }
  };
  await button(page, 'Jogar').focus();
  await padPress(13);
  assert.equal(await button(page, 'Tutorial da Estação Maré').evaluate(el => el === document.activeElement), true);
  await padPress(0);
  await lesson(page, 'Cruze o vão').waitFor();
  await tutorialHud(page).getByText('✕ / A', { exact: true }).waitFor();
  await padJump('Agarre a borda');
  // V não é uma ação válida nesta etapa, mas troca o dispositivo ativo sem avançar o treino.
  await page.keyboard.press('v');
  await tutorialHud(page).getByText('Espaço', { exact: true }).waitFor();
  await lesson(page, 'Agarre a borda').waitFor();
  await padJump('Suba na laje');
  await tutorialHud(page).getByText('✕ / A', { exact: true }).waitFor();
  await padPress(0);
  await lesson(page, 'Lance o drone').waitFor();
  await padPress(3);
  await lesson(page, 'Recolha o drone').waitFor();
  await padPress(3);
  await lesson(page, 'Ative o relé').waitFor();
  await tutorialHud(page).getByText('R2 / RT', { exact: true }).waitFor();
  await padState(page, [6]);
  await page.locator('.crosshair.aim.target').waitFor();
  await padState(page, [6, 7]);
  try { await page.getByRole('dialog', { name: 'Treino concluído!' }).waitFor(); }
  finally { await padState(page); }
  assert.deepEqual(await challengeHistory(page), {});
  assert.deepEqual(errors, []);
});

test('pular ou reiniciar o tutorial não altera a próxima partida do Desafio', async t => {
  const { page, errors } = await openPage(t);
  await button(page, 'Passeio').click();
  await button(page, 'Equipar drone').click();
  assert.equal(await button(page, 'Equipar drone').getAttribute('aria-pressed'), 'false');
  await button(page, 'Tutorial da Estação Maré').click();
  await lesson(page, 'Cruze o vão').waitFor();
  await jumpWithKeys(page, 'Agarre a borda');
  await page.keyboard.press('Escape');
  await page.getByRole('dialog', { name: 'Treino em pausa' }).waitFor();
  await button(page, 'Continuar tutorial').click();
  await lesson(page, 'Agarre a borda').waitFor();
  await page.keyboard.press('Escape');
  await button(page, 'Reiniciar tutorial').click();
  await lesson(page, 'Cruze o vão').waitFor();
  await jumpWithKeys(page, 'Agarre a borda');
  await page.keyboard.press('Escape');
  await button(page, 'Pular tutorial').click();
  assert.equal(await button(page, 'Passeio').getAttribute('aria-pressed'), 'true');
  assert.equal(await button(page, 'Equipar drone').getAttribute('aria-pressed'), 'false');
  assert.deepEqual(await challengeHistory(page), {});
  await button(page, 'Desafio').click();
  await button(page, 'Jogar').click();
  await page.locator('main.playing .hud-top').waitFor();
  assert.match(await page.locator('.hud-mission').innerText(), /Relés\s+0\s*\/\s*3/);
  assert.equal(await page.locator('.damage-reading b').innerText(), '0,00%');
  assert.equal(await page.getByLabel('3 de 3 de energia').count(), 1);
  const spawn = (await entries(page, 'physics-ready')).at(-1).detail.spawn;
  assert.ok(Math.abs(spawn[0]) < 0.01 && Math.abs(spawn[2] - 13.7) < 0.01);
  assert.equal(await tutorialHud(page).count(), 0);
  assert.deepEqual(errors, []);
});
