import * as T from 'three';
import R from '@dimforge/rapier3d-compat';
import { airborneModel } from './art';
import type { Level } from './level';
import type { Player } from './player';
import type { AudioFX } from './audio';

export type AirPhase = 'patrol' | 'warning' | 'dive' | 'turn' | 'stunned' | 'return';
export type AirPatrol = [T.Vector3, T.Vector3];
const radius = 0.56;
const hull = new R.Ball(radius);
const still = { x: 0, y: 0, z: 0 };
const upright = { x: 0, y: 0, z: 0, w: 1 };
const up = new T.Vector3(0, 1, 0);
const turnSeconds = 1.9;

function freeDistance(terrain: R.Collider, at: T.Vector3, dir: T.Vector3, length: number) {
  if (length < 0.0001 || !terrain.isEnabled()) return length;
  const hit = terrain.castShape(still, hull, at, upright, dir, 0, length, true);
  return hit ? Math.max(0, hit.time_of_impact - 0.025) : length;
}

export function findAirPatrol(level: Level): AirPatrol | null {
  const { layout, terrain } = level;
  function valid(a: T.Vector3, b: T.Vector3) {
    const dir = b.clone().sub(a);
    const length = dir.length();
    if (length < 2.8 || length > 13 || Math.abs(dir.y) > 1.4) return false;
    const nearSpawn = new T.Line3(a, b).closestPointToPoint(layout.spawn, true, new T.Vector3());
    return (
      nearSpawn.distanceTo(layout.spawn) > 4.5 &&
      !terrain.intersectsShape(hull, a, upright) &&
      !terrain.intersectsShape(hull, b, upright) &&
      freeDistance(terrain, a, dir.divideScalar(length), length) >= length
    );
  }
  if (layout.airPatrol && valid(...layout.airPatrol)) return layout.airPatrol;
  // As rondas e os relés já estão nas coordenadas em metros do modelo importado.
  const floors = [...layout.relays, ...layout.patrols.flatMap((p) => p.slice(0, 2))];
  const above = floors.map((p) => p.clone().addScaledVector(up, 2.35));
  for (let i = 0; i < above.length; i++) {
    for (const b of above.slice(i + 1)) if (valid(above[i], b)) return [above[i], b];
  }
  return null;
}

export class AirSentinel {
  readonly art = airborneModel();
  phase: AirPhase = 'patrol';
  private remaining = 0;
  private end = 1;
  private reachedPilotLine = false;
  private struck = false;
  private turnHeading = 0;
  private readonly launch = new T.Vector3();
  private readonly locked = new T.Vector3();
  private readonly exit = new T.Vector3();
  private readonly dir = new T.Vector3();
  constructor(
    private terrain: R.Collider,
    private patrol: AirPatrol,
    private audio: AudioFX,
  ) {
    this.reset();
  }
  reset() {
    this.phase = 'patrol';
    this.remaining = 1.35;
    this.end = 1;
    this.art.root.position.copy(this.patrol[0]);
    this.face(this.dir.subVectors(this.patrol[1], this.patrol[0]));
    this.art.animate(0, this.phase);
  }
  private face(dir: T.Vector3) {
    if (Math.hypot(dir.x, dir.z) > 0.001) this.art.root.rotation.y = Math.atan2(dir.x, dir.z);
  }
  stun() {
    if (this.phase !== 'turn') return false;
    this.phase = 'stunned';
    this.remaining = 5.5;
    return true;
  }
  private startTurn() {
    this.phase = 'turn';
    this.remaining = turnSeconds;
    this.turnHeading = this.art.root.rotation.y;
  }
  private readyToDive(player: Player) {
    const p = this.art.root.position;
    this.locked.copy(player.feet).y += 0.94;
    const d = this.dir.subVectors(this.locked, p);
    const length = d.length();
    if (length > 7.6 || Math.hypot(d.x, d.z) < 1.2 || d.y > 0.55 || d.y < -2.9) return false;
    if (freeDistance(this.terrain, p, d.divideScalar(length), length) < length) return false;
    this.face(d);
    d.y = 0;
    d.normalize();
    // O piloto pode sair dessa linha desde o primeiro sinal de alerta.
    this.exit.copy(this.locked).addScaledVector(d, 1.65).y += 0.15;
    this.launch.copy(p);
    this.reachedPilotLine = this.struck = false;
    this.phase = 'warning';
    this.remaining = 0.9;
    this.audio.play('swoopWarning');
    return true;
  }
  step(dt: number, player: Player, hit: (direction: T.Vector3) => void) {
    this.remaining = Math.max(0, this.remaining - dt);
    const p = this.art.root.position;
    if (this.phase === 'warning') {
      if (this.remaining === 0) this.phase = 'dive';
      return;
    }
    if (this.phase === 'turn') {
      this.art.root.rotation.y =
        this.turnHeading + Math.PI * T.MathUtils.smoothstep(1 - this.remaining / turnSeconds, 0, 1);
      if (this.remaining === 0) this.phase = 'return';
      return;
    }
    if (this.phase === 'stunned') {
      if (this.remaining === 0) this.phase = 'return';
      return;
    }
    if (this.phase === 'patrol' && this.remaining === 0) {
      if (this.readyToDive(player)) return;
      this.remaining = 0.14;
    }
    const diving = this.phase === 'dive';
    let goal: T.Vector3, speed: number;
    if (diving) {
      goal = this.reachedPilotLine ? this.exit : this.locked;
      speed = 8.5;
    } else if (this.phase === 'return') {
      goal = this.reachedPilotLine ? this.locked : this.launch;
      speed = 2.9;
    } else {
      goal = this.patrol[this.end];
      speed = 1.45;
    }
    const d = this.dir.subVectors(goal, p);
    const length = d.length();
    if (length > 0.0001) d.divideScalar(length);
    const step = Math.min(speed * dt, length);
    const travel = freeDistance(this.terrain, p, d, step);
    this.face(d);
    if (diving && !this.struck && travel > 0) {
      const contact = player.collider.castShape(still, hull, p, upright, d, 0, travel, true);
      if (contact) {
        this.struck = true;
        hit(d);
      }
    }
    p.addScaledVector(d, travel);
    if (travel < step) {
      if (diving) this.startTurn();
      else if (this.phase === 'patrol') this.end = 1 - this.end;
      return;
    }
    if (step < length) return;
    if (diving) {
      if (this.reachedPilotLine) this.startTurn();
      else this.reachedPilotLine = true;
    } else if (this.phase === 'return') {
      if (this.reachedPilotLine) this.reachedPilotLine = false;
      else {
        this.phase = 'patrol';
        this.remaining = 1.8;
      }
    } else this.end = 1 - this.end;
  }
}
