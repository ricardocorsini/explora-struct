import R from '@dimforge/rapier3d-compat';
import * as T from 'three';
import { FEET, HALF, RADIUS, safeFloor, type Level } from './level';

export interface Ledge {
  hang: T.Vector3;
  lift: T.Vector3;
  stand: T.Vector3;
  inward: T.Vector3;
}

const down = { x: 0, y: -1, z: 0 };
const upright = { x: 0, y: 0, z: 0, w: 1 };
const still = { x: 0, y: 0, z: 0 };
const hull = new R.Capsule(HALF, RADIUS);
const reach = 0.52;
const handHeight = 1.46;

function clearPath(terrain: R.Collider, from: T.Vector3, to: T.Vector3) {
  const end = to.clone();
  end.y += FEET;
  if (terrain.intersectsShape(hull, end, upright)) return false;
  const delta = to.clone().sub(from);
  const start = from.clone();
  start.y += FEET;
  // Ao usar o deslocamento como velocidade, [0, 1] percorre todo o trecho.
  return (
    delta.lengthSq() < 1e-8 || !terrain.castShape(still, hull, start, upright, delta, 0, 1, false)
  );
}

export function findLedge(level: Level, feet: T.Vector3, x: number, z: number): Ledge | null {
  const length = Math.hypot(x, z);
  const forward = new T.Vector3(x / length, 0, z / length);
  const across = new T.Vector3(-forward.z, 0, forward.x);
  const probe = feet.clone().addScaledVector(forward, reach);
  probe.y += 1.61;
  const terrain = level.terrain;
  const top = terrain.castRayAndGetNormal(new R.Ray(probe, down), 0.44, true);
  if (!top || top.normal.y < 0.89) return null;
  const y = probe.y - top.timeOfImpact;
  const ray = new R.Ray({ x: 0, y: y + 0.09, z: 0 }, down);
  function supported(point: T.Vector3) {
    ray.origin.x = point.x;
    ray.origin.z = point.z;
    const hit = terrain.castRayAndGetNormal(ray, 0.18, true);
    return !!hit && hit.normal.y > 0.89;
  }
  // A transição vazio/piso funciona também em lajes importadas sem face lateral.
  function edgeAt(offset: number) {
    const start = feet.clone().addScaledVector(across, offset);
    const sample = start.clone();
    let lo = 0,
      hi = reach + 0.19;
    if (supported(start) || !supported(sample.addScaledVector(forward, hi))) return null;
    for (let i = 0; i < 7; i++) {
      const mid = (lo + hi) / 2;
      if (supported(sample.copy(start).addScaledVector(forward, mid))) hi = mid;
      else lo = mid;
    }
    return start.addScaledVector(forward, hi).setY(y);
  }
  const a = edgeAt(-0.14),
    b = edgeAt(0.14);
  if (!a || !b) return null;
  const tangent = b.clone().sub(a).normalize();
  const inward = new T.Vector3(tangent.z, 0, -tangent.x);
  if (inward.dot(forward) < 0.68) return null;
  const edge = a.clone().lerp(b, 0.5);
  if (edge.clone().sub(feet).dot(inward) > reach) return null;
  const sample = new T.Vector3();
  for (const side of [-0.32, 0, 0.32]) {
    const lip = edge.clone().addScaledVector(tangent, side);
    if (
      supported(sample.copy(lip).addScaledVector(inward, -0.05)) ||
      !supported(sample.copy(lip).addScaledVector(inward, 0.05)) ||
      !supported(sample.copy(lip).addScaledVector(inward, 0.82))
    )
      return null;
  }
  const stand = safeFloor(level.world, edge.clone().addScaledVector(inward, 0.46), terrain);
  if (!stand) return null;
  const hang = edge.clone().addScaledVector(inward, -(RADIUS + 0.035));
  hang.y -= handHeight;
  const lift = hang.clone().setY(stand.y);
  if (
    !clearPath(terrain, feet, hang) ||
    !clearPath(terrain, hang, lift) ||
    !clearPath(terrain, lift, stand)
  )
    return null;
  return { hang, lift, stand, inward };
}
