import * as T from 'three';
import { deinterleaveGeometry } from 'three/addons/utils/BufferGeometryUtils.js';
import { Brush, Evaluator, SUBTRACTION, computeMeshVolume } from 'three-bvh-csg';

import type { CutSize } from './types';

export const cutRadii = { drone: 0.6, pilot: 1.15 };
export const largeCharges = 2;
const maxDepth = 2.5;
const segments = 32;

export interface CutTarget {
  mesh: T.Mesh;
  geometry: T.BufferGeometry;
  point: T.Vector3;
  normal: T.Vector3;
  depth: number;
}

function worldNormal(hit: T.Intersection) {
  return hit
    .face!.normal.clone()
    .applyNormalMatrix(new T.Matrix3().getNormalMatrix(hit.object.matrixWorld));
}

// A distância da primeira face da colisão impede selecionar uma peça atrás de um obstáculo.
export function findCutTarget(
  meshes: T.Mesh[],
  ray: T.Ray,
  terrainDistance: number,
): CutTarget | null {
  if (terrainDistance < 0) return null;
  const caster = new T.Raycaster(
    ray.origin,
    ray.direction,
    Math.max(0, terrainDistance - 0.025),
    terrainDistance + 0.025,
  );
  const front = caster.intersectObjects(meshes, false)[0];
  if (!front?.face) return null;
  const mesh = front.object as T.Mesh;
  const normal = worldNormal(front);
  if (normal.dot(ray.direction) >= -0.04) return null;
  // A segunda face fecha a passagem e limita o recorte à espessura desta peça.
  caster.set(front.point.clone().addScaledVector(normal, -maxDepth), normal);
  caster.near = 0;
  caster.far = maxDepth - 0.002;
  const back = caster
    .intersectObject(mesh, false)
    .reverse()
    .find((hit) => hit.face && worldNormal(hit).dot(normal) < -0.5);
  return back
    ? { mesh, geometry: mesh.geometry, point: front.point, normal, depth: maxDepth - back.distance }
    : null;
}

function flipWinding(geometry: T.BufferGeometry) {
  if (!geometry.index) {
    geometry.setIndex(Array.from({ length: geometry.attributes.position.count }, (_, i) => i));
  }
  const index = geometry.index!.array;
  for (let i = 0; i < index.length; i += 3) [index[i], index[i + 1]] = [index[i + 1], index[i]];
}

export function makeCut(target: CutTarget, size: CutSize): T.BufferGeometry | null {
  const { mesh, point, normal, depth } = target;
  if (mesh.geometry !== target.geometry) return null;
  const source = mesh.geometry.clone();
  deinterleaveGeometry(source);
  // Calcular em metros, perto da origem, inclusive para IFC em mm e instâncias espelhadas.
  const toCut = new T.Matrix4()
    .makeTranslation(-point.x, -point.y, -point.z)
    .multiply(mesh.matrixWorld);
  source.applyMatrix4(toCut);
  const mirrored = toCut.determinant() < 0;
  if (mirrored) flipWinding(source);
  if (!source.attributes.normal) source.computeVertexNormals();
  const radius = cutRadii[size];
  const cylinder = new T.CylinderGeometry(radius, radius, depth + 0.12, segments);
  const rotation = new T.Quaternion().setFromUnitVectors(new T.Vector3(0, 1, 0), normal);
  cylinder.applyQuaternion(rotation);
  cylinder.translate((-normal.x * depth) / 2, (-normal.y * depth) / 2, (-normal.z * depth) / 2);
  const evaluator = new Evaluator();
  evaluator.useGroups = false;
  evaluator.attributes = Object.keys(source.attributes);
  for (const key of evaluator.attributes) {
    if (cylinder.getAttribute(key)) continue;
    const itemSize = source.getAttribute(key).itemSize;
    const values = new Float32Array(itemSize * cylinder.attributes.position.count);
    if (key === 'color') values.fill(1);
    cylinder.setAttribute(key, new T.BufferAttribute(values, itemSize));
  }
  try {
    const output = evaluator.evaluate(
      new Brush(source, mesh.material),
      new Brush(cylinder, mesh.material),
      SUBTRACTION,
    ).geometry;
    const original = computeMeshVolume(source);
    const removed = original - (output.index?.count ? computeMeshVolume(output) : 0);
    if (!(removed > Math.max(1e-6, original * 1e-9))) {
      output.dispose();
      return null;
    }
    output.applyMatrix4(toCut.invert());
    if (mirrored) flipWinding(output);
    return output;
  } finally {
    source.dispose();
    cylinder.dispose();
  }
}

export function previewRing() {
  const ring = new T.Mesh(
    new T.RingGeometry(0.96, 1, segments),
    new T.MeshBasicMaterial({
      color: 0x75ffe4,
      side: T.DoubleSide,
      toneMapped: false,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    }),
  );
  ring.visible = false;
  return ring;
}
