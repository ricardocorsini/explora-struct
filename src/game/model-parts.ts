import * as T from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

export const boxGeo = new T.BoxGeometry(1, 1, 1);
export const ballGeo = new T.SphereGeometry(1, 18, 12);
const roundedCache = new Map<string, T.BufferGeometry>();
export const triGeo = new T.CylinderGeometry(1, 1, 1, 12);
export function shape(
  parent: T.Object3D,
  geo: T.BufferGeometry,
  mat: T.Material,
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  d: number,
) {
  const mesh = new T.Mesh(geo, mat);
  mesh.position.set(x, y, z);
  mesh.scale.set(w, h, d);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}
export function rounded(
  parent: T.Object3D,
  mat: T.Material,
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  d: number,
  r = 0.055,
) {
  const key = [w, h, d, r].join('/');
  if (!roundedCache.has(key)) roundedCache.set(key, new RoundedBoxGeometry(w, h, d, 2, r));
  return shape(parent, roundedCache.get(key)!, mat, x, y, z, 1, 1, 1);
}
export function pivot(parent: T.Object3D, x: number, y: number, z: number) {
  const g = new T.Group();
  g.position.set(x, y, z);
  parent.add(g);
  return g;
}
export function sharedGeometries() {
  return new Set<T.BufferGeometry>([boxGeo, ballGeo, triGeo, ...roundedCache.values()]);
}
