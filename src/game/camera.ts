import R from '@dimforge/rapier3d-compat';
import { MathUtils, type Vector3 } from 'three';

const lens = new R.Ball(0.14);
const upright = { x: 0, y: 0, z: 0, w: 1 };

/** Encurta o braço da câmera imediatamente junto à estrutura e suaviza a saída. */
export function cameraTravel(
  world: R.World,
  pivot: Vector3,
  direction: Vector3,
  distance: number,
  previous: number,
  dt: number,
) {
  const hit = world.castShape(
    pivot,
    upright,
    direction,
    lens,
    0,
    distance,
    true,
    R.QueryFilterFlags.ONLY_FIXED,
  );
  const limit = hit ? MathUtils.clamp((hit.time_of_impact - 0.065) / distance, 0, 1) : 1;
  return Math.min(limit, MathUtils.damp(previous, limit, 11, dt));
}
