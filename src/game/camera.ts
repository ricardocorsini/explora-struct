import R from '@dimforge/rapier3d-compat';
import { MathUtils, type PerspectiveCamera, type Vector3 } from 'three';

const droneLens = new R.Ball(0.14);
const upright = { x: 0, y: 0, z: 0, w: 1 };

function clearLength(
  world: R.World,
  pivot: Vector3,
  direction: Vector3,
  distance: number,
  lens: R.Ball,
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
  return hit ? MathUtils.clamp(hit.time_of_impact - 0.065, 0, distance) : distance;
}

export function cameraTravel(
  world: R.World,
  pivot: Vector3,
  direction: Vector3,
  distance: number,
  previous: number,
  dt: number,
) {
  const limit = clearLength(world, pivot, direction, distance, droneLens) / distance;
  return Math.min(limit, MathUtils.damp(previous, limit, 11, dt));
}

/** Distância em metros: mudar o zoom não multiplica a folga junto a uma parede. */
export class ShoulderBoom {
  private length = Infinity;
  private hold = 0;
  private lens = new R.Ball(0.16);

  reset() {
    this.length = Infinity;
    this.hold = 0;
  }
  solve(
    world: R.World,
    eye: Vector3,
    direction: Vector3,
    wanted: number,
    cam: PerspectiveCamera,
    dt: number,
  ) {
    const halfHeight = cam.near * Math.tan(MathUtils.degToRad(cam.fov / 2));
    this.lens.radius = Math.max(
      0.16,
      Math.hypot(cam.near, halfHeight, halfHeight * cam.aspect) + 0.03,
    );
    const limit = clearLength(world, eye, direction, wanted, this.lens);
    if (limit < wanted && limit <= this.length + 0.015) this.hold = 0.1;
    else this.hold = Math.max(0, this.hold - dt);
    if (limit <= this.length) this.length = limit;
    else if (!this.hold) this.length = MathUtils.damp(this.length, limit, 7, dt);
    return this.length;
  }
}
