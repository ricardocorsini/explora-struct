import * as T from 'three';
import R from '@dimforge/rapier3d-compat';
import type { Input } from './input';
import { FEET, HALF, RADIUS, type Level } from './level';
import { avatar, releaseObject } from './art';
import type { AudioFX } from './audio';
import { ScoutDrone } from './scout';
import { cameraTravel } from './camera';

const clamp = T.MathUtils.clamp,
  Y = new T.Vector3(0, 1, 0);
export class Player {
  readonly actor = avatar();
  readonly scout: ScoutDrone;
  readonly feet = new T.Vector3();
  readonly previous = new T.Vector3();
  readonly velocity = new T.Vector3();
  readonly checkpoint = new T.Vector3();
  readonly body: R.RigidBody;
  readonly collider: R.Collider;
  readonly controller: R.KinematicCharacterController;
  yaw = 0;
  pitch = -0.14;
  grounded = false;
  heading = Math.PI;
  armed = false;
  aiming = false;
  private hipFireTime = 0;
  private aimBlend = 0;
  private cameraTravel = 1;
  private jumpBuffer = 0;
  private grace = 0;
  private jumping = false;
  private dashLeft = 0;
  private dashUsed = false;
  private dashCooldown = 0;
  private dashVector = new T.Vector3();
  private camForward = new T.Vector3();
  private camRight = new T.Vector3();
  private cameraPivot = new T.Vector3();
  private cameraTarget = new T.Vector3();
  private desired = new T.Vector3();
  constructor(
    private level: Level,
    scene: T.Object3D,
    private audio: AudioFX,
  ) {
    const w = level.world;
    this.body = w.createRigidBody(R.RigidBodyDesc.kinematicPositionBased());
    this.collider = w.createCollider(R.ColliderDesc.capsule(HALF, RADIUS), this.body);
    this.controller = w.createCharacterController(0.018);
    this.controller.enableAutostep(0.32, 0.12, false);
    this.controller.enableSnapToGround(0.25);
    this.controller.setMaxSlopeClimbAngle((48 * Math.PI) / 180);
    this.controller.setMinSlopeSlideAngle((50 * Math.PI) / 180);
    this.scout = new ScoutDrone(level, this);
    this.checkpoint.copy(level.layout.spawn);
    this.reset(true);
    scene.add(this.actor.root);
  }
  reset(camera = false) {
    this.scout.recall();
    this.feet.copy(this.checkpoint);
    this.previous.copy(this.feet);
    this.velocity.set(0, 0, 0);
    const loc = { x: this.feet.x, y: this.feet.y + FEET + 0.018, z: this.feet.z };
    this.body.setTranslation(loc, true);
    this.body.setNextKinematicTranslation(loc);
    this.level.world.step();
    this.grounded = false;
    this.jumpBuffer = this.grace = this.dashLeft = this.dashCooldown = 0;
    this.dashUsed = this.jumping = false;
    if (camera) {
      this.yaw = this.level.layout.yaw;
      this.pitch = -0.14;
      this.heading = Math.PI - this.yaw;
      this.aiming = false;
      this.hipFireTime = this.aimBlend = 0;
      this.cameraTravel = 1;
    }
    this.actor.root.position.copy(this.feet);
    this.actor.root.rotation.y = this.heading;
  }
  get weaponRaised() {
    return this.aiming || this.hipFireTime > 0;
  }
  standBy() {
    this.velocity.x = this.velocity.z = 0;
    this.aiming = this.jumping = false;
    this.dashLeft = this.jumpBuffer = this.hipFireTime = 0;
    this.actor.setOpacity(1);
  }
  look(input: Input, dt: number) {
    this.yaw += input.lookX;
    this.pitch = clamp(this.pitch + input.lookY, -1.12, 1.04);
    input.lookX = input.lookY = 0;
    if (input.recenter) {
      this.yaw = Math.PI - this.heading;
      this.pitch = -0.14;
      input.recenter = false;
    }
    this.aiming = input.aim;
    this.hipFireTime = this.armed && input.fire ? 0.24 : Math.max(0, this.hipFireTime - dt);
  }
  step(dt: number, input?: Input) {
    const speed = this.aiming ? 3.15 : input?.run ? 7.45 : 4.45;
    const moveX = input?.moveX ?? 0,
      moveZ = input?.moveZ ?? 0;
    const x = moveX * Math.cos(this.yaw) + moveZ * Math.sin(this.yaw);
    const z = moveX * Math.sin(this.yaw) - moveZ * Math.cos(this.yaw);
    const accel = 1 - Math.exp(-dt * (this.grounded ? 15 : 5.8));
    this.velocity.x = T.MathUtils.lerp(this.velocity.x, x * speed, accel);
    this.velocity.z = T.MathUtils.lerp(this.velocity.z, z * speed, accel);
    if (input?.jump) {
      this.jumpBuffer = 0.14;
      input.jump = false;
    } else this.jumpBuffer = Math.max(0, this.jumpBuffer - dt);
    this.grace = this.grounded ? 0.105 : Math.max(0, this.grace - dt);
    this.dashCooldown = Math.max(0, this.dashCooldown - dt);
    if (this.grounded) {
      this.dashUsed = false;
      this.jumping = false;
    }
    if (this.jumpBuffer > 0 && this.grace > 0) {
      this.velocity.y = 8.55;
      this.grace = this.jumpBuffer = 0;
      this.grounded = false;
      this.jumping = true;
      this.audio.play('jump');
    } else if (this.jumping && !input?.jumpHeld && this.velocity.y > 3.4) {
      this.velocity.y = 3.4;
      this.jumping = false;
    }
    if (input?.dash && !this.dashUsed && this.dashCooldown <= 0) {
      this.dashVector.set(x, 0, z);
      if (this.dashVector.lengthSq() < 0.02)
        this.dashVector.set(Math.sin(this.heading), 0, Math.cos(this.heading));
      this.dashVector.normalize();
      this.dashUsed = true;
      this.dashLeft = 0.215;
      this.dashCooldown = 0.55;
      this.audio.play('dash');
    }
    if (input) input.dash = false;
    this.velocity.y = Math.max(-25, this.velocity.y - 23.8 * dt);
    this.desired.copy(this.velocity);
    if (this.dashLeft > 0) {
      this.dashLeft -= dt;
      this.desired.x = this.dashVector.x * 12.6;
      this.desired.z = this.dashVector.z * 12.6;
      if (!this.grounded) this.desired.y = Math.max(-1.4, this.desired.y);
    }
    this.desired.multiplyScalar(dt);
    const w = this.level.world;
    this.controller.computeColliderMovement(
      this.collider,
      this.desired,
      R.QueryFilterFlags.ONLY_FIXED,
    );
    const move = this.controller.computedMovement(),
      at = this.body.translation();
    this.body.setNextKinematicTranslation({ x: at.x + move.x, y: at.y + move.y, z: at.z + move.z });
    this.grounded = this.controller.computedGrounded() && this.velocity.y <= 0;
    if (this.grounded) this.velocity.y = -1.7;
    else if (this.velocity.y > 0 && move.y < this.desired.y - 0.015) this.velocity.y = 0;
    this.previous.copy(this.feet);
    w.step();
    this.feet.copy(this.body.translation());
    this.feet.y -= FEET;
    if (this.weaponRaised || Math.hypot(x, z) > 0.05) {
      const angle = this.weaponRaised ? Math.PI - this.yaw : Math.atan2(x, z);
      const diff = Math.atan2(Math.sin(angle - this.heading), Math.cos(angle - this.heading));
      this.heading += diff * (1 - Math.exp(-dt * 17));
    }
  }
  pose(alpha: number, dt: number, t: number) {
    const visual = this.actor.root;
    visual.position.lerpVectors(this.previous, this.feet, alpha);
    visual.rotation.y = this.heading;
    this.actor.animate(
      dt,
      Math.hypot(this.velocity.x, this.velocity.z),
      this.grounded,
      this.weaponRaised,
      this.dashLeft > 0,
      t,
    );
  }
  frame(cam: T.PerspectiveCamera, alpha: number, dt: number, t: number) {
    this.pose(alpha, dt, t);
    const visual = this.actor.root;
    const forward = this.camForward.set(
      Math.sin(this.yaw) * Math.cos(this.pitch),
      Math.sin(this.pitch),
      -Math.cos(this.yaw) * Math.cos(this.pitch),
    );
    const right = this.camRight.set(Math.cos(this.yaw), 0, Math.sin(this.yaw));
    const eye = this.cameraPivot.copy(visual.position).addScaledVector(Y, this.armed ? 1.46 : 1.38);
    this.aimBlend = T.MathUtils.damp(this.aimBlend, this.aiming ? 1 : 0, 14, dt);
    const distance = T.MathUtils.lerp(this.armed ? 4.35 : 4.55, 2.55, this.aimBlend);
    // No Desafio a câmera se aproxima pela mesma linha de visão ao apertar a mira.
    const shoulder = this.armed
      ? clamp(cam.aspect * 0.56, 0.52, 1.35)
      : T.MathUtils.lerp(0.22, 0.62, this.aimBlend);
    const delta = this.desired
      .copy(forward)
      .multiplyScalar(-distance)
      .addScaledVector(right, shoulder);
    const wanted = delta.length();
    delta.normalize();
    this.cameraTravel = cameraTravel(this.level.world, eye, delta, wanted, this.cameraTravel, dt);
    const cameraDistance = wanted * this.cameraTravel;
    cam.position.copy(eye).addScaledVector(delta, cameraDistance);
    const target = this.cameraTarget.copy(cam.position).add(forward);
    if (!this.armed) target.lerp(eye.addScaledVector(forward, 0.38), 1 - this.aimBlend);
    cam.lookAt(target);
    const fov = T.MathUtils.lerp(66, 54, this.aimBlend);
    if (Math.abs(cam.fov - fov) > 0.002) {
      cam.fov = fov;
      cam.updateProjectionMatrix();
    }
    cam.updateMatrixWorld();
    // Se uma parede comprimir a câmera, só o avatar perde opacidade na linha da mira.
    const shoulderClearance = this.armed
      ? T.MathUtils.smoothstep(shoulder * this.cameraTravel, 0.27, Math.min(0.65, shoulder))
      : 1;
    const nearFade = T.MathUtils.smoothstep(cameraDistance, 0.33, 0.88);
    this.actor.setOpacity(nearFade * T.MathUtils.lerp(0.14, 1, shoulderClearance));
    visual.updateMatrixWorld(true);
  }
  dispose() {
    this.scout.dispose();
    this.actor.root.removeFromParent();
    releaseObject(this.actor.root, true);
    this.level.world.removeCharacterController(this.controller);
    this.level.world.removeRigidBody(this.body);
  }
}
