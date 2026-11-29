// Modelo autoral em metros. Y aponta para cima. A decoração não entra na colisão.
import * as T from 'three';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { mkdir, writeFile } from 'node:fs/promises';

globalThis.FileReader = class {
  async readAsArrayBuffer(blob) {
    this.result = await blob.arrayBuffer();
    this.onloadend?.();
  }
};

const scene = new T.Scene();
scene.name = 'Estação Maré';
scene.userData = { projeto: 'ExploraStruct', campanha: 'Vão Livre', unidade: 'm' };
const colors = {
  calcario: 0xd8cbb2,
  concreto: 0xb7b4a5,
  sombra: 0x858f88,
  junta: 0xa2a496,
  petroleo: 0x234c55,
  pintura: 0x167c87,
  laranja: 0xeb652f,
  areia: 0xf6c55c,
  aco: 0x47585a,
  branco: 0xf1e9cf,
  vidro: 0x1d3943,
  ferrugem: 0xa94e30,
};
const materials = Object.fromEntries(
  Object.entries(colors).map(([name, color]) => [
    name,
    Object.assign(new T.MeshStandardMaterial({ color, roughness: 0.85, vertexColors: true }), {
      name,
    }),
  ]),
);
const batches = new Map();
let section = 'Fundação',
  next = 47;
const rand = () => (next = (next * 1664525 + 1013904223) >>> 0) / 4294967296;
function store(geo, mat, solid = true, cuttable = false) {
  const key = [section, mat, solid ? 'estrutura' : 'detalhe'].join('|');
  let group = batches.get(key);
  if (!group && !cuttable) batches.set(key, (group = []));
  const pos = geo.attributes.position;
  const rgb = [];
  const tint = 0.91 + rand() * 0.09;
  const n = geo.attributes.normal;
  for (let i = 0; i < pos.count; i++) {
    const ao = tint * (0.9 + 0.1 * Math.max(0, n.getY(i)));
    rgb.push(ao, ao, ao);
    // UV em metros para a textura de fôrma usada pelo jogo.
    const nx = Math.abs(n.getX(i)),
      ny = Math.abs(n.getY(i));
    if (ny > 0.6) geo.attributes.uv.setXY(i, pos.getX(i) / 3, pos.getZ(i) / 3);
    else geo.attributes.uv.setXY(i, (nx > 0.6 ? pos.getZ(i) : pos.getX(i)) / 3, pos.getY(i) / 3);
  }
  geo.setAttribute('color', new T.Float32BufferAttribute(rgb, 3));
  if (cuttable) {
    const mesh = new T.Mesh(geo, materials[mat]);
    mesh.name = section + ' · recorte ' + scene.children.length;
    mesh.userData.recortavel = true;
    scene.add(mesh);
  } else group.push(geo);
}
function box(x, y, z, w, h, d, m = 'concreto', solid = true) {
  store(new T.BoxGeometry(w, h, d).translate(x, y, z), m, solid);
}
function slab(x0, x1, z0, z1, y, t = 0.4, mat = 'calcario') {
  store(new T.BoxGeometry(x1 - x0, t, z1 - z0).translate((x0 + x1) / 2, y - t / 2, (z0 + z1) / 2), mat, true, true);
}
function rod(a, b, r, m = 'aco', solid = false, sides = 8) {
  const A = new T.Vector3(...a),
    B = new T.Vector3(...b),
    dir = B.clone().sub(A);
  const geo = new T.CylinderGeometry(r, r, dir.length(), sides);
  geo.applyQuaternion(
    new T.Quaternion().setFromUnitVectors(new T.Vector3(0, 1, 0), dir.normalize()),
  );
  geo.translate(...A.lerp(B, 0.5).toArray());
  store(geo, m, solid);
}
function railing(a, b, base, paint = 'pintura') {
  const length = Math.hypot(a[0] - b[0], a[1] - b[1]);
  const count = Math.ceil(length / 2.1);
  for (let i = 0; i <= count; i++) {
    const x = T.MathUtils.lerp(a[0], b[0], i / count),
      z = T.MathUtils.lerp(a[1], b[1], i / count);
    rod([x, base, z], [x, base + 1, z], 0.05, paint, true);
  }
  for (const y of [0.46, 1])
    rod([a[0], base + y, a[1]], [b[0], base + y, b[1]], y === 1 ? 0.055 : 0.033, paint, true);
}
function marker(name, kind, pos, extra = {}) {
  const node = new T.Object3D();
  node.name = name;
  node.position.set(...pos);
  node.userData = { vaoLivre: kind, ...extra };
  scene.add(node);
}
function stairs(startX, endX, z, width, bottom, top) {
  const count = 22,
    run = (endX - startX) / count,
    rise = (top - bottom) / count;
  for (let i = 0; i < count; i++) {
    const x = startX + (i + 0.5) * run,
      y = bottom + (i + 1) * rise;
    // Dentes apoiados sobre uma longarina inclinada, livres na face inferior.
    box(x, y - 0.16, z, Math.abs(run) + 0.005, 0.32, width, 'calcario');
    if (i % 4 === 0 || i === count - 1)
      box(
        x - Math.sign(run) * (Math.abs(run) / 2 - 0.06),
        y + 0.007,
        z,
        0.065,
        0.012,
        width - 0.07,
        'areia',
        false,
      );
  }
  for (const side of [-1, 1]) {
    const sz = z + side * (width / 2 - 0.065);
    rod([startX, bottom - 0.24, sz], [endX, top - 0.24, sz], 0.17, 'sombra', true);
    for (let i = 0; i <= count; i += 2) {
      const x = startX + i * run,
        y = bottom + i * rise;
      rod([x, y, sz], [x, y + 0.94, sz], 0.038, 'petroleo', true);
    }
    rod([startX, bottom + 0.94, sz], [endX, top + 0.94, sz], 0.054, 'pintura', true);
  }
}

// Cais de chegada e plataforma sobre estacas.
slab(-12, 12, -8, 8.2, 0, 0.75);
slab(-2.2, 2.2, 8.2, 17, 0, 0.48);
for (const x of [-10.8, -0.2, 10.8])
  for (const z of [-6.9, 6.85]) {
    box(x, -3.15, z, 0.92, 5.9, 0.92, 'sombra');
    box(x, -1.02, z, 1.52, 0.6, 1.52, 'concreto');
  }
for (const x of [-1.56, 1.56])
  for (const z of [10, 15.7]) box(x, -2.8, z, 0.53, 5.4, 0.55, 'sombra');
railing([-2.13, 16.75], [-2.13, 8.4], 0);
railing([2.13, 16.75], [2.13, 8.4], 0);
railing([-2.12, 16.85], [2.12, 16.85], 0);
for (const x of [-1.9, 1.9]) box(x, 0.008, 12.3, 0.074, 0.01, 8.2, 'areia', false);
for (let z = 9; z < 16; z += 1) {
  box(0, 0.006, z, 0.1, 0.012, 0.45, 'branco', false);
  for (const x of [-2.12, 2.12]) box(x, 0.12, z, 0.16, 0.24, 0.3, 'laranja', false);
}
// Painel do cais visível a partir do ponto de partida. Há passagem pelas laterais.
section = 'Painel do cais';
store(new T.BoxGeometry(4.8, 3.2, 0.26).translate(0, 1.6, 6.8), 'pintura', true, true);
section = 'Pórticos';
for (const x of [-10.9, -4.8, 3.35, 10.85])
  for (const z of [-6.9, 1.6, 7.46]) {
    if (x === -4.8 && z === 1.6) continue;
    box(x, 1.94, z, 0.62, 3.89, 0.64, 'concreto');
    box(x, 0.43, z, 0.634, 0.83, 0.654, 'pintura', false);
    box(x, 0.88, z, 0.642, 0.09, 0.663, 'areia', false);
  }
for (const z of [-6.9, 7.46]) box(0, 3.71, z, 23.2, 0.66, 0.43, 'sombra');
for (const x of [-10.9, 10.85]) box(x, 3.77, -0.1, 0.55, 0.54, 15.4, 'sombra');
section = 'Galeria';
slab(-11.86, 11.86, -7.85, -2.0, 4.24);
slab(-11.86, -5.45, -2.0, 2.2, 4.24);
slab(3.05, 11.86, -2.0, 2.0, 4.24);
// Junta aberta: atalho de salto de 1,60 m e passagem contínua pelo fundo.
slab(0.6, 11.86, 2.0, 3.96, 4.24);
slab(0.6, 4.85, 3.96, 7.85, 4.24);
slab(6.45, 11.86, 3.96, 7.85, 4.24);
for (const x of [4.72, 6.58])
  for (let z = 4.22; z < 7.72; z += 0.48) box(x, 4.248, z, 0.14, 0.014, 0.29, 'areia', false);
slab(-11.86, 0.6, 6.95, 7.85, 4.24);
stairs(-8.42, 0.62, 4.83, 2.34, 0, 4.24);
railing([-11.65, -7.6], [-11.65, 2.02], 4.24);
railing([11.6, -7.6], [11.6, 7.58], 4.24);
railing([-11.5, -7.64], [11.5, -7.64], 4.24);
railing([0.9, 7.63], [4.68, 7.63], 4.24);
railing([6.63, 7.63], [11.5, 7.63], 4.24);
// Guarda-corpo interrompido no vão para permitir o salto opcional.
railing([3.18, -1.88], [3.18, 0.82], 4.24);
section = 'Mirante';
slab(-11.7, -0.03, -7.7, -1.82, 8.46, 0.42);
for (const x of [-10.9, -0.67])
  for (const z of [-6.9, -2.32]) {
    box(x, 6.16, z, 0.5, 3.87, 0.48, 'concreto');
  }
box(-5.8, 7.96, -2.26, 11.55, 0.55, 0.5, 'sombra');
stairs(8.98, -0.045, -4.33, 2.15, 4.24, 8.46);
railing([-11.47, -7.46], [-11.47, -2.02], 8.46);
railing([-11.47, -7.47], [-0.31, -7.47], 8.46);
railing([-11.47, -2.02], [-0.32, -2.02], 8.46);

// Junta de fôrma e tirantes aparentes nas bordas das lajes.
section = 'Fôrmas';
for (const [x0, x1, z, y] of [
  [-12, 12, 8.204, -0.31],
  [0.6, 4.85, 7.854, 4.03],
  [6.45, 11.86, 7.854, 4.03],
  [-11.7, -0.03, -1.816, 8.24],
]) {
  for (let x = x0 + 0.62; x < x1; x += 1.56) {
    box(x, y, z, 0.018, 0.32, 0.012, 'junta', false);
    for (const dx of [-0.26, 0.26])
      rod([x + dx, y, z], [x + dx, y, z + 0.012], 0.034, 'sombra', false, 6);
  }
}
section = 'Casa de máquinas';
slab(-11.25, -7.0, -7.4, -4.74, 11.44, 0.25);
for (const [x, z, w, d] of [
  [-11.02, -6.0, 0.24, 2.5],
  [-9.1, -7.25, 4.0, 0.23],
  [-7.21, -6.0, 0.24, 2.5],
])
  box(x, 9.85, z, w, 2.78, d, 'concreto');
box(-9.06, 9.74, -4.84, 3.6, 2.52, 0.16, 'pintura', true);
for (let x = -10.38; x <= -7.65; x += 0.29)
  box(x, 10.16, -4.73, 0.12, 0.8, 0.13, 'petroleo', false);
for (let x = -10.4; x < -7.5; x += 1.18) box(x, 11.52, -5.9, 0.68, 0.26, 1.2, 'aco', false);
section = 'Marcação';
for (let x = 2.3; x <= 10; x += 0.57)
  if (x < 4.58 || x > 6.65) box(x, 3.97, 7.868, 0.38, 0.14, 0.025, 'laranja', false);
for (let i = 0; i < 8; i++) box(10.4, 0.009, 4.0 - i * 0.43, 1.2, 0.016, 0.2, 'areia', false);
for (const x of [-11.71, 11.72])
  for (const z of [-5.4, -3.7, -2, 1.0, 3.0, 4.8]) {
    box(x, 0.26, z, 0.33, 0.53, 0.88, 'petroleo', true);
    box(x, 0.43, z, 0.34, 0.12, 0.89, 'areia', false);
  }
section = 'Grua';
// Torre e lança treliçadas no fundo da galeria.
const cx = 7.35,
  cz = -6.66,
  towerTop = 16.55;
box(cx, 4.48, cz, 2.1, 0.46, 1.72, 'sombra', true);
for (const dx of [-0.48, 0.48])
  for (const dz of [-0.43, 0.43]) {
    rod([cx + dx, 4.65, cz + dz], [cx + dx, towerTop, cz + dz], 0.09, 'laranja', true);
  }
for (let y = 4.72; y < towerTop - 0.35; y += 1.39) {
  const h = Math.min(1.39, towerTop - y);
  for (const dz of [-0.43, 0.43]) {
    rod([cx - 0.48, y, cz + dz], [cx + 0.48, y + h, cz + dz], 0.048, 'laranja');
    rod([cx + 0.48, y, cz + dz], [cx - 0.48, y + h, cz + dz], 0.042, 'ferrugem');
    rod([cx - 0.48, y, cz + dz], [cx + 0.48, y, cz + dz], 0.057, 'laranja');
  }
  for (const dx of [-0.48, 0.48])
    rod([cx + dx, y, cz - 0.43], [cx + dx, y + h, cz + 0.43], 0.05, 'laranja');
}
const left = -11.7,
  right = 12.5,
  boom = 16.05;
for (const z of [cz - 0.49, cz + 0.49]) {
  rod([left, boom, z], [right, boom, z], 0.09, 'laranja');
  for (let x = left; x < right - 0.01; x += 1.6) {
    const end = Math.min(right, x + 1.6);
    rod([x, boom, z], [(end + x) / 2, boom + 0.95, cz], 0.045, 'laranja');
    rod([(end + x) / 2, boom + 0.95, cz], [end, boom, z], 0.055, 'laranja');
    rod([x, boom, cz - 0.49], [x, boom, cz + 0.49], 0.045, 'ferrugem');
  }
}
rod([left, boom + 0.95, cz], [right, boom + 0.95, cz], 0.09, 'laranja');
for (const x of [cx - 0.53, cx + 0.53]) rod([x, boom, cz], [cx, 19.0, cz], 0.1, 'laranja');
for (const x of [left + 0.8, cx - 7.0, right - 0.4])
  rod([cx, 19, cz], [x, boom + 0.95, cz], 0.033, 'aco');
box(cx - 1.05, 15.6, cz, 1.27, 1.25, 1.27, 'areia', false);
box(cx - 1.1, 15.7, cz + 0.644, 1.0, 0.65, 0.025, 'vidro', false);
for (let i = 0; i < 4; i++) box(10.52 + i * 0.46, 15.72, cz, 0.42, 1.4, 1.32, 'sombra', false);
box(-5.85, 15.92, cz, 1.05, 0.28, 0.91, 'petroleo', false);
for (const x of [-6.02, -5.72]) rod([x, 15.8, cz], [x, 13.28, cz], 0.027, 'aco');
box(-5.87, 13.2, cz, 0.55, 0.25, 0.38, 'areia', false);
section = 'Dutos';
for (const x of [-10.38, -10.04, -9.7]) {
  rod([x, 0.13, -6.48], [x, 3.4, -6.48], 0.12, 'laranja', true);
  rod([x, 3.4, -6.48], [x, 3.4, -3.05], 0.12, 'laranja', true);
}
marker('Chegada', 'spawn', [0, 0.03, 13.7], { yaw: 0 });
marker('Relé do cais', 'relay', [-4.75, 0, 6.12]);
marker('Rasante oeste', 'airPatrol', [2.15, 6.65, 5.5], { ordem: 0 });
marker('Rasante leste', 'airPatrol', [8.7, 6.65, 5.5], { ordem: 1 });
marker('Relé da galeria', 'relay', [8.8, 4.24, 5.74]);
marker('Relé do mirante', 'relay', [-5.45, 8.46, -3.4]);
for (const [i, arr] of [
  [
    1,
    [
      [4.4, 0, 5.4],
      [8.3, 0, 1.3],
      [4.0, 0, -1.5],
    ],
  ],
  [
    2,
    [
      [7.9, 4.24, 4.7],
      [8.5, 4.24, 0.0],
      [5.5, 4.24, -1.0],
    ],
  ],
  [
    3,
    [
      [-3.8, 8.46, -4.8],
      [-6.15, 8.46, -6.3],
      [-5.8, 8.46, -3.4],
    ],
  ],
]) {
  for (const [j, point] of arr.entries())
    marker('Ronda ' + i + '-' + j, 'patrol', point, { rota: i, ordem: j });
}
marker('Cais', 'sign', [0.01, 3.64, 7.75], { text: 'MARÉ   /   01', scale: 1.65 });
marker('Galeria', 'sign', [8.6, 3.97, 7.9], { text: '02    GALERIA', scale: 1.0 });
marker('Mirante', 'sign', [-7.3, 8.2, -1.78], { text: '03    MIRANTE', scale: 0.98 });
for (const [key, geos] of batches) {
  const [group, mat, kind] = key.split('|');
  const mesh = new T.Mesh(mergeGeometries(geos), materials[mat]);
  mesh.name = group + ' · ' + mat + ' · ' + kind;
  mesh.userData = { decorativo: kind === 'detalhe' };
  scene.add(mesh);
}
const binary = await new GLTFExporter().parseAsync(scene, { binary: true, onlyVisible: false });
const dir = new URL('../public/modelos/', import.meta.url);
await mkdir(dir, { recursive: true });
await writeFile(new URL('estacao-mare.glb', dir), Buffer.from(binary));
console.log('Estação Maré · ' + (binary.byteLength / 1024).toFixed(0) + ' KiB');
