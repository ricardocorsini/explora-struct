import * as T from 'three';
import { LineSegmentsBVH } from 'three-mesh-bvh';
import { visibleEdges } from './inspection-edges';

export type InspectionProjection = T.PerspectiveCamera | T.OrthographicCamera;
export type SnapKind = 'vertex' | 'edge' | 'surface';
export type InspectionSnapPoint = { point: T.Vector3; kind: SnapKind };
export type SnapPointer = { x: number; y: number; width: number; height: number; radius: number };
type Candidate = {
  point: T.Vector3; kind: 'vertex' | 'edge'; mesh: T.Mesh; instance?: number;
  sx: number; sy: number; depth: number; distance: number;
};

export function inspectionDepth(point: T.Vector3, camera: InspectionProjection) {
  const m = camera.matrixWorldInverse.elements;
  return -(m[2] * point.x + m[6] * point.y + m[10] * point.z + m[14]);
}

/** Parte de uma aresta que ainda está dentro da câmera e do plano de corte. */
function clipEdge(a: T.Vector3, b: T.Vector3, za: number, zb: number, near: number, far: number, cut?: T.Plane | null) {
  let start = 0, end = 1;
  const halfSpace = (d0: number, d1: number) => {
    if (d0 < 0 && d1 < 0) return false;
    if (d0 < 0) start = Math.max(start, d0 / (d0 - d1));
    else if (d1 < 0) end = Math.min(end, d0 / (d0 - d1));
    return start <= end;
  };
  if (!halfSpace(za - near, zb - near) || !halfSpace(far - za, far - zb) ||
      (cut && !halfSpace(cut.distanceToPoint(a), cut.distanceToPoint(b)))) return null;
  return { start, end };
}

const probes = [[0, -1], [1, 0], [0, 1], [-1, 0], [-1, -1], [1, -1], [1, 1], [-1, 1]];

export class InspectionSnap {
  private trees = new WeakMap<T.Mesh, LineSegmentsBVH | null>();
  invalidate() { this.trees = new WeakMap(); }

  pick(
    pointer: SnapPointer, camera: InspectionProjection, meshes: readonly T.Mesh[],
    surfaceAt: (x: number, y: number) => T.Intersection<T.Mesh> | null, cut?: T.Plane | null,
  ): InspectionSnapPoint | null {
    const { x, y, width, height, radius } = pointer;
    if (width <= 0 || height <= 0 || radius <= 0) return null;
    const ndcX = (px: number) => 2 * px / width - 1, ndcY = (py: number) => 1 - 2 * py / height;
    const surface = (px: number, py: number) => surfaceAt(ndcX(px), ndcY(py));
    const perspective = camera instanceof T.PerspectiveCamera;
    const projection = new T.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    const fx = width / (2 * radius), fy = height / (2 * radius);
    const pickProjection = new T.Matrix4().set(
      fx, 0, 0, -ndcX(x) * fx,
      0, fy, 0, -ndcY(y) * fy,
      0, 0, 1, 0,
      0, 0, 0, 1,
    ).multiply(projection);
    const seen = new Set<string>();
    const candidates: Candidate[] = [];
    const a = new T.Vector3(), b = new T.Vector3(), point = new T.Vector3();
    const sa = new T.Vector3(), sb = new T.Vector3();
    const frustum = new T.Frustum(), localClip = new T.Matrix4(), world = new T.Matrix4();
    const add = (kind: Candidate['kind'], target: T.Vector3, sx: number, sy: number, mesh: T.Mesh, instance?: number) => {
      const distance = (sx - x) ** 2 + (sy - y) ** 2;
      if (distance > radius ** 2 || sx < 0 || sy < 0 || sx >= width || sy >= height) return;
      const key = [mesh.id, instance, kind, target.x.toFixed(7), target.y.toFixed(7), target.z.toFixed(7)].join('/');
      if (seen.has(key)) return;
      seen.add(key);
      candidates.push({ point: target.clone(), sx, sy, depth: inspectionDepth(target, camera), distance, kind, mesh, instance });
    };
    const edge = (mesh: T.Mesh, instance?: number) => {
      const za = inspectionDepth(a, camera), zb = inspectionDepth(b, camera);
      const clip = clipEdge(a, b, za, zb, camera.near, camera.far, cut);
      if (!clip) return;
      const pa = sa.lerpVectors(a, b, clip.start).applyMatrix4(projection);
      const pb = sb.lerpVectors(a, b, clip.end).applyMatrix4(projection);
      const ax = (pa.x + 1) * width / 2, ay = (1 - pa.y) * height / 2;
      const bx = (pb.x + 1) * width / 2, by = (1 - pb.y) * height / 2;
      if (clip.start === 0) add('vertex', a, ax, ay, mesh, instance);
      if (clip.end === 1) add('vertex', b, bx, by, mesh, instance);
      const dx = bx - ax, dy = by - ay, length = dx ** 2 + dy ** 2;
      if (length < 1e-9) return;
      const t = T.MathUtils.clamp(((x - ax) * dx + (y - ay) * dy) / length, 0, 1);
      const da = perspective ? T.MathUtils.lerp(za, zb, clip.start) : 1;
      const db = perspective ? T.MathUtils.lerp(za, zb, clip.end) : 1;
      // O parâmetro medido na tela é projetivo. Corrige-o antes de interpolar no mundo.
      const affine = t * da / ((1 - t) * db + t * da);
      const at = T.MathUtils.lerp(clip.start, clip.end, affine);
      add('edge', point.lerpVectors(a, b, at), ax + dx * t, ay + dy * t, mesh, instance);
    };
    const scan = (mesh: T.Mesh, bounds: T.Box3, model: T.Matrix4, instance?: number) => {
      frustum.setFromProjectionMatrix(localClip.multiplyMatrices(pickProjection, model));
      if (!frustum.intersectsBox(bounds)) return;
      const tree = this.tree(mesh);
      if (!tree) return;
      const { geometry } = tree, pos = geometry.getAttribute('position'), index = geometry.index;
      tree.shapecast({
        intersectsBounds: (box) => frustum.intersectsBox(box),
        intersectsRange: (offset, count) => {
          for (let i = offset * 2, end = (offset + count) * 2; i < end; i += 2) {
            a.fromBufferAttribute(pos, index ? index.getX(i) : i).applyMatrix4(model);
            b.fromBufferAttribute(pos, index ? index.getX(i + 1) : i + 1).applyMatrix4(model);
            edge(mesh, instance);
          }
          return false;
        },
      });
    };
    for (const mesh of meshes) {
      if (!camera.layers.test(mesh.layers)) continue;
      const geometry = mesh.geometry;
      if (!geometry.boundingBox) geometry.computeBoundingBox();
      const bounds = geometry.boundingBox;
      if (!bounds || bounds.isEmpty()) continue;
      if (mesh instanceof T.InstancedMesh) {
        if (!mesh.boundingBox) mesh.computeBoundingBox();
        frustum.setFromProjectionMatrix(localClip.multiplyMatrices(pickProjection, mesh.matrixWorld));
        if (!mesh.boundingBox || !frustum.intersectsBox(mesh.boundingBox)) continue;
        for (let i = 0; i < mesh.count; i++) {
          mesh.getMatrixAt(i, world);
          scan(mesh, bounds, world.premultiply(mesh.matrixWorld), i);
        }
      } else scan(mesh, bounds, mesh.matrixWorld);
    }
    candidates.sort((u, v) => Number(u.kind === 'edge') - Number(v.kind === 'edge') ||
      u.distance - v.distance || u.depth - v.depth);
    for (const candidate of candidates) {
      const { point: p, depth, sx, sy, mesh, instance, kind } = candidate;
      const hit = surface(sx, sy);
      const epsilon = Math.max(1e-5, depth * 1e-7);
      const hitDepth = hit ? inspectionDepth(hit.point, camera) : Infinity;
      if (hitDepth < depth - epsilon) continue;
      const onMesh = (value: typeof hit) => value?.object === mesh && value.instanceId === instance;
      if (onMesh(hit) && Math.abs(hitDepth - depth) <= epsilon) return { point: p, kind };
      // O raio exato pode escapar pela silhueta. Confirma visibilidade pelo lado interno da aresta.
      const worldPerPixel = (perspective ? 2 * depth : 2) / (height * camera.projectionMatrix.elements[5]);
      const limitSquared = (worldPerPixel * 3) ** 2;
      if (probes.some(([dx, dy]) => {
        const inside = surface(sx + dx * 0.7, sy + dy * 0.7);
        return inside && onMesh(inside) && inside.point.distanceToSquared(p) <= limitSquared;
      })) return { point: p, kind };
    }
    const hit = surface(x, y);
    return hit ? { point: hit.point, kind: 'surface' } : null;
  }

  private tree(mesh: T.Mesh) {
    if (this.trees.has(mesh)) return this.trees.get(mesh)!;
    const geometry = visibleEdges(mesh);
    const tree = geometry?.getAttribute('position').count ? new LineSegmentsBVH(geometry) : null;
    this.trees.set(mesh, tree);
    return tree;
  }
}
