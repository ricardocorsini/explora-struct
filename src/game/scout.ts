import * as T from 'three';
import R from '@dimforge/rapier3d-compat';
import { cameraTravel } from './camera';
import type { Input } from './input';
import type { Level } from './level';
import type { Player } from './player';

const upright = { x: 0, y: 0, z: 0, w: 1 };
const zero = { x: 0, y: 0, z: 0 };
const hull = new R.RoundCylinder(0.125, 0.425, 0.045);
const launchAngles = [0, Math.PI / 2, -Math.PI / 2, Math.PI];
const cruiseSpeed = 4.5,
  fastSpeed = 7.5;
const gravity = 12,
  jetAcceleration = 25;

export class ScoutDrone {
  active = false;
  equipped = true;
  thrusting = false;
  grounded = false;
  yaw = 0;
  pitch = -0.22;
  readonly position = new T.Vector3();
  readonly velocity = new T.Vector3();
  private previous = new T.Vector3();
  private launchY = 0;
  private travel = 1;
  private forward = new T.Vector3();
  private offset = new T.Vector3();
  private target = new T.Vector3();
  private readonly body: R.RigidBody;
  private readonly collider: R.Collider;
  private readonly controller: R.KinematicCharacterController;
  constructor(
    private level: Level,
    private pilot: Player,
  ) {
    const w = level.world;
    this.body = w.createRigidBody(R.RigidBodyDesc.kinematicPositionBased());
    this.collider = w.createCollider(new R.ColliderDesc(hull), this.body);
    this.controller = w.createCharacterController(0.012);
    this.body.setEnabled(false);
    this.dock();
  }
  private dock() {
    const { scout, dock } = this.pilot.actor;
    dock.add(scout.root);
    scout.root.position.set(0, 0, 0);
    scout.root.rotation.set(-Math.PI / 2, 0, 0);
    scout.root.scale.setScalar(0.52);
    scout.root.visible = this.equipped;
    scout.animate(1, false, 0, 0, 0);
  }
  setEquipped(value: boolean) {
    this.equipped = value;
    if (!value) this.recall();
    this.pilot.actor.scout.root.visible = value;
  }
  private launchPoint() {
    const origin = this.pilot.feet.clone();
    origin.y += 1.2;
    const { terrain } = this.level;
    const directions = launchAngles.map((angle) => {
      const yaw = this.pilot.yaw + angle;
      return new T.Vector3(Math.sin(yaw), 0.1, -Math.cos(yaw)).normalize();
    });
    directions.push(new T.Vector3(0, 1, 0));
    for (const direction of directions) {
      const end = origin.clone().addScaledVector(direction, 1.1);
      const wall = terrain.castShape(zero, hull, origin, upright, direction, 0.015, 1.1, false);
      if (
        !wall &&
        !terrain.intersectsShape(hull, end, upright) &&
        !this.pilot.collider.intersectsShape(hull, end, upright)
      )
        return end;
    }
    return null;
  }
  launch() {
    if (this.active || !this.equipped) return false;
    const scene = this.pilot.actor.root.parent;
    const start = this.launchPoint();
    if (!scene || !start) return false;
    this.pilot.standBy();
    this.body.setEnabled(true);
    this.body.setTranslation(start, true);
    this.body.setNextKinematicTranslation(start);
    this.level.world.propagateModifiedBodyPositionsToColliders();
    this.position.copy(start);
    this.previous.copy(start);
    this.launchY = start.y;
    this.velocity.set(0, 0, 0);
    this.yaw = this.pilot.yaw;
    this.pitch = T.MathUtils.clamp(this.pilot.pitch, -1.18, 1.12);
    this.travel = 1;
    this.thrusting = this.grounded = false;
    const visual = this.pilot.actor.scout.root;
    scene.add(visual);
    visual.position.copy(start);
    visual.rotation.set(0, Math.PI - this.yaw, 0);
    visual.scale.setScalar(1);
    visual.visible = this.active = true;
    return true;
  }
  recall() {
    if (!this.active) return;
    this.body.setEnabled(false);
    this.active = this.thrusting = this.grounded = false;
    this.velocity.set(0, 0, 0);
    this.dock();
  }
  get relativeHeight() {
    return this.position.y - this.launchY;
  }
  look(input: Input) {
    this.yaw += input.lookX;
    this.pitch = T.MathUtils.clamp(this.pitch + input.lookY, -1.35, 1.2);
    input.lookX = input.lookY = 0;
    if (input.recenter) {
      this.pitch = -0.22;
      input.recenter = false;
    }
  }
  /** Prepara o deslocamento do drone. O passo do piloto avança o mesmo mundo uma única vez. */
  step(dt: number, input: Input) {
    this.thrusting = input.jetHeld || input.jump;
    input.jump = input.dash = false;
    const speed = input.run ? fastSpeed : cruiseSpeed;
    const sin = Math.sin(this.yaw),
      cos = Math.cos(this.yaw);
    const x = input.moveX * cos + input.moveZ * sin;
    const z = input.moveX * sin - input.moveZ * cos;
    this.velocity.x = T.MathUtils.damp(this.velocity.x, x * speed, 6, dt);
    this.velocity.z = T.MathUtils.damp(this.velocity.z, z * speed, 6, dt);
    const acceleration = (this.thrusting ? jetAcceleration : 0) - gravity;
    this.velocity.y = T.MathUtils.clamp(this.velocity.y + acceleration * dt, -7, 5.6);
    const wanted = this.offset.copy(this.velocity).multiplyScalar(dt);
    this.controller.computeColliderMovement(this.collider, wanted);
    const moved = this.controller.computedMovement();
    this.grounded = this.controller.computedGrounded() && this.velocity.y <= 0;
    if (this.grounded || (this.velocity.y > 0 && moved.y < wanted.y - 0.001)) this.velocity.y = 0;
    this.previous.copy(this.position);
    this.position.copy(this.body.translation()).add(moved);
    this.body.setNextKinematicTranslation(this.position);
  }
  frame(cam: T.PerspectiveCamera, alpha: number, dt: number, time: number) {
    const model = this.pilot.actor.scout;
    model.root.position.lerpVectors(this.previous, this.position, alpha);
    model.root.rotation.y = Math.PI - this.yaw;
    const sin = Math.sin(this.yaw),
      cos = Math.cos(this.yaw);
    const ahead = this.velocity.x * sin - this.velocity.z * cos;
    const side = this.velocity.x * cos + this.velocity.z * sin;
    model.animate(dt, this.thrusting, ahead * 0.028, side * 0.032, time);
    const forward = this.forward.set(
      sin * Math.cos(this.pitch),
      Math.sin(this.pitch),
      -cos * Math.cos(this.pitch),
    );
    const boom = this.offset.copy(forward).multiplyScalar(-2.7);
    boom.y += 0.48;
    const distance = boom.length();
    boom.normalize();
    const pivot = model.root.position;
    this.travel = cameraTravel(this.level.world, pivot, boom, distance, this.travel, dt);
    cam.position.copy(pivot).addScaledVector(boom, distance * this.travel);
    this.target.copy(pivot).addScaledVector(forward, 1.35);
    this.target.y += 0.22;
    cam.lookAt(this.target);
    if (cam.fov !== 66) {
      cam.fov = 66;
      cam.updateProjectionMatrix();
    }
    cam.updateMatrixWorld();
    model.root.visible = distance * this.travel > 0.43;
  }
  dispose() {
    this.recall();
    this.level.world.removeCharacterController(this.controller);
    this.level.world.removeRigidBody(this.body);
  }
}
