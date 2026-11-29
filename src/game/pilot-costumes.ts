import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { ballGeo, boxGeo, pivot, rounded, shape } from './model-parts';

type Paint = Record<string, T.MeshStandardMaterial>;

function finish(color: number, roughness: number, metalness = 0) {
  return new T.MeshStandardMaterial({ color, roughness, metalness, alphaHash: true });
}

// Cada peça deste grupo acompanha a mesma articulação. Uma malha por material
// conserva o relevo e evita uma chamada de desenho por costura ou presilha.
function batchRigidParts(group: T.Group) {
  const parts = new Map<T.Material, T.Mesh<T.BufferGeometry, T.Material>[]>();
  for (const mesh of group.children) {
    if (!(mesh instanceof T.Mesh) || Array.isArray(mesh.material)) continue;
    const batch = parts.get(mesh.material);
    if (batch) batch.push(mesh);
    else parts.set(mesh.material, [mesh]);
  }
  for (const [material, batch] of parts) {
    if (batch.length < 2) continue;
    const shapes = batch.map((mesh) => {
      mesh.updateMatrix();
      const geometry = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone();
      return geometry.applyMatrix4(mesh.matrix);
    });
    const merged = mergeGeometries(shapes);
    for (const geometry of shapes) geometry.dispose();
    if (!merged) continue;
    const mesh = new T.Mesh(merged, material);
    mesh.castShadow = mesh.receiveShadow = true;
    group.remove(...batch);
    group.add(mesh);
  }
}

export function dressPilots(head: T.Group, body: T.Group, paint: Paint) {
  const explorer = pivot(head, 0, 0, 0);
  const inspector = pivot(head, 0, 0, 0);
  const explorerVest = pivot(body, 0, 0, 0);
  const inspectorVest = pivot(body, 0, 0, 0);
  const skin = finish(0xa76242, 0.83),
    lips = finish(0x814c40, 0.84);
  const hair = finish(0x30252a, 0.83),
    eyes = finish(0x241d22, 0.27);
  const metal = finish(0x91a6a6, 0.38, 0.65),
    piping = finish(0xa9552c, 0.77);
  const enamel = finish(0xf0eadd, 0.38, 0.08);
  const glass = finish(0x163c49, 0.19, 0.47);
  const glint = finish(0x62909a, 0.22, 0.35);
  const finishes = [skin, lips, hair, eyes, metal, piping, enamel, glass, glint];

  // Casco de exploração, junta da viseira e fechos dos dois lados do capacete.
  rounded(explorer, paint.ivory, 0, 0, 0, 0.54, 0.45, 0.45, 0.145);
  rounded(explorer, paint.dark, 0, -0.012, 0.153, 0.509, 0.27, 0.182, 0.092);
  rounded(explorer, glass, 0, -0.004, 0.177, 0.493, 0.249, 0.154, 0.077);
  rounded(explorer, glint, -0.065, 0.065, 0.25, 0.19, 0.012, 0.011, 0.005);
  rounded(explorer, paint.light, 0.126, 0.046, 0.252, 0.075, 0.019, 0.012, 0.005);
  rounded(explorer, paint.suit, 0, 0.18, -0.015, 0.48, 0.105, 0.44, 0.048);
  rounded(explorer, paint.stripe, 0, 0.208, -0.015, 0.088, 0.062, 0.44, 0.03);
  rounded(explorer, paint.dark, 0, -0.02, -0.216, 0.28, 0.103, 0.037, 0.015);
  for (const s of [-1, 1]) {
    shape(explorer, ballGeo, paint.joint, s * 0.251, -0.017, -0.015, 0.061, 0.094, 0.089);
    rounded(explorer, metal, s * 0.297, -0.017, -0.016, 0.026, 0.084, 0.091, 0.012);
    rounded(explorer, paint.signal, s * 0.312, -0.017, -0.016, 0.014, 0.047, 0.054, 0.006);
    rounded(explorer, paint.stripe, s * 0.079, -0.016, -0.237, 0.095, 0.027, 0.013, 0.006);
    rounded(explorerVest, piping, s * 0.115, 0.25, 0.176, 0.018, 0.27, 0.029, 0.008);
    rounded(explorerVest, paint.dark, s * 0.168, 0.24, -0.244, 0.093, 0.3, 0.11, 0.039);
    rounded(explorerVest, paint.stripe, s * 0.168, 0.29, -0.298, 0.065, 0.037, 0.016, 0.007);
  }
  rounded(explorerVest, paint.dark, -0.078, 0.299, 0.193, 0.139, 0.082, 0.034, 0.014);
  rounded(explorerVest, paint.light, -0.088, 0.307, 0.212, 0.085, 0.017, 0.009, 0.004);
  rounded(explorerVest, metal, 0, 0.056, 0.18, 0.12, 0.067, 0.037, 0.014);

  rounded(explorerVest, paint.ivory, 0, 0.43, 0.16, 0.45, 0.09, 0.08);
  for (const s of [-1, 1]) {
    rounded(explorerVest, paint.dark, s * 0.208, 0.11, 0.08, 0.106, 0.092, 0.19, 0.034);
    shape(explorerVest, boxGeo, metal, s * 0.203, 0.13, 0.177, 0.044, 0.018, 0.012);
    for (const x of [-0.029, 0.029]) {
      shape(explorer, ballGeo, paint.joint, s * 0.122 + x, -0.019, -0.236, 0.007, 0.007, 0.006);
    }
  }
  // Rosto esculpido em volumes separados para manter olhos, nariz e boca legíveis à distância.
  shape(inspector, ballGeo, hair, 0, -0.052, -0.029, 0.219, 0.215, 0.194);
  rounded(inspector, skin, 0, -0.02, 0.043, 0.394, 0.337, 0.332, 0.124);
  for (const s of [-1, 1]) {
    shape(inspector, ballGeo, skin, s * 0.194, -0.038, 0.026, 0.034, 0.054, 0.032);
    shape(inspector, ballGeo, eyes, s * 0.082, -0.012, 0.209, 0.021, 0.024, 0.01);
    shape(inspector, ballGeo, enamel, s * 0.082 - 0.004, -0.006, 0.218, 0.005, 0.005, 0.003);
    rounded(inspector, hair, s * 0.085, 0.038, 0.204, 0.066, 0.012, 0.013, 0.006).rotation.z =
      -s * 0.04;
    shape(inspector, ballGeo, hair, s * 0.187, 0.011, -0.055, 0.039, 0.099, 0.1);
  }
  shape(inspector, ballGeo, skin, 0, -0.046, 0.207, 0.033, 0.033, 0.031);
  rounded(inspector, lips, 0, -0.098, 0.203, 0.068, 0.014, 0.016, 0.006);
  for (const s of [-1, 1]) {
    rounded(inspector, lips, s * 0.033, -0.095, 0.201, 0.02, 0.011, 0.013, 0.005).rotation.z =
      s * 0.35;
    shape(inspector, ballGeo, hair, s * 0.055, -0.129, -0.253, 0.057, 0.077, 0.065);
  }
  shape(inspector, ballGeo, hair, 0, -0.137, -0.199, 0.105, 0.094, 0.107);
  shape(inspector, ballGeo, enamel, 0, 0.132, -0.007, 0.253, 0.162, 0.228);
  shape(inspector, ballGeo, enamel, 0, 0.113, 0.041, 0.286, 0.024, 0.279);
  rounded(inspector, enamel, 0, 0.26, -0.021, 0.064, 0.07, 0.236, 0.031);
  rounded(inspector, paint.teal, 0, 0.165, 0.212, 0.087, 0.05, 0.018, 0.008);
  rounded(inspector, enamel, 0, 0.166, 0.223, 0.041, 0.012, 0.006, 0.003);
  for (const s of [-1, 1]) {
    rounded(inspector, paint.teal, s * 0.233, 0.146, -0.035, 0.028, 0.025, 0.105, 0.011);
    rounded(inspectorVest, paint.stripe, s * 0.158, 0.28, 0.18, 0.073, 0.35, 0.033, 0.015);
    rounded(
      inspectorVest,
      paint.stripe,
      s * 0.206,
      0.32,
      -0.187,
      0.069,
      0.26,
      0.038,
      0.015,
    ).rotation.z = -s * 0.17;
  }
  rounded(inspectorVest, paint.stripe, 0, 0.153, 0.186, 0.486, 0.046, 0.036, 0.016);
  rounded(inspectorVest, paint.joint, 0, 0.26, 0.184, 0.012, 0.33, 0.018, 0.005);
  rounded(inspectorVest, paint.dark, 0.117, 0.338, 0.212, 0.081, 0.12, 0.05, 0.017);
  rounded(inspectorVest, paint.dark, 0.143, 0.422, 0.211, 0.013, 0.073, 0.014, 0.005);
  rounded(inspectorVest, paint.light, 0.117, 0.36, 0.239, 0.052, 0.017, 0.01, 0.004);
  rounded(inspectorVest, enamel, -0.12, 0.251, 0.208, 0.068, 0.089, 0.009, 0.004);
  rounded(inspectorVest, paint.teal, -0.12, 0.275, 0.214, 0.06, 0.018, 0.006, 0.003);
  rounded(inspectorVest, paint.suit, 0, 0.286, -0.323, 0.363, 0.196, 0.048, 0.02);
  rounded(inspector, paint.joint, 0, 0.091, -0.222, 0.159, 0.042, 0.03, 0.014);
  for (const x of [-0.041, 0, 0.041])
    shape(inspector, boxGeo, metal, x, 0.09, -0.239, 0.009, 0.026, 0.008);
  shape(inspectorVest, ballGeo, paint.joint, -0.133, 0.248, 0.215, 0.01, 0.012, 0.004);
  for (const y of [0.239, 0.254])
    shape(inspectorVest, boxGeo, metal, -0.106, y, 0.215, 0.023, 0.006, 0.004);
  for (const s of [-1, 1]) {
    rounded(inspectorVest, paint.teal, s * 0.153, 0.08, 0.178, 0.158, 0.083, 0.061, 0.02);
    rounded(inspectorVest, paint.joint, s * 0.153, 0.107, 0.207, 0.151, 0.034, 0.023, 0.01);
    shape(inspectorVest, ballGeo, metal, s * 0.153, 0.105, 0.218, 0.009, 0.009, 0.006);
  }
  for (const y of [0.242, 0.302])
    rounded(inspectorVest, paint.stripe, 0, y, -0.35, 0.327, 0.023, 0.012, 0.005);

  for (const group of [explorer, inspector, explorerVest, inspectorVest]) batchRigidParts(group);
  return { explorer, inspector, explorerVest, inspectorVest, finishes };
}
