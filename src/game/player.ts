import * as T from 'three';
import R from '@dimforge/rapier3d-compat';
import type { Input } from './input';
import { FEET, HALF, RADIUS, type Level } from './level';
import { avatar, releaseObject } from './art';
import type { AudioFX } from './audio';
import { ScoutDrone } from './scout';
import { ShoulderBoom } from './camera';
import { findLedge, type Ledge } from './ledge';
import { LandingDust } from './landing-dust';

const clamp = T.MathUtils.clamp,
  Y = new T.Vector3(0, 1, 0);
export type MovementAction = 'jumped' | 'grabbed' | 'climbed' | 'released';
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
  private boom = new ShoulderBoom();
  private eyeHeight = NaN;
  private shoulderFraction = 1;
  private dust = new LandingDust();
  private sight: T.Vector3 | null = null;
  private dashFocus: T.Vector3 | null = null;
  private ledge: Ledge | null = null;
  private climbTime = 0;
  private grabCooldown = 0;
  get ledgeState() {
    return this.ledge ? (this.climbTime > 0 ? 'climbing' : 'hanging') : null;
  }
  private airTime = 0;
  private landing = 0;
  private brake = 0;
  private dashBlend = 0;
  private groundVelocity = new T.Vector3();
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
    this.ledge = null;
    this.climbTime = this.grabCooldown = 0;
    this.feet.copy(this.checkpoint);
    this.previous.copy(this.feet);
    this.velocity.set(0, 0, 0);
    this.groundVelocity.set(0, 0, 0);
    this.airTime = this.landing = this.brake = this.dashBlend = 0;
    this.sight = this.dashFocus = null;
    this.dust.clear();
    this.actor.resetPose();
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
      this.boom.reset();
      this.eyeHeight = NaN;
      this.shoulderFraction = 1;
    }
    this.actor.root.position.copy(this.feet);
    this.actor.root.rotation.y = this.heading;
  }
  get weaponRaised() {
    return this.aiming || this.hipFireTime > 0;
  }
  setSight(point: T.Vector3 | null) {
    this.sight = point;
  }
  hide() {
    this.actor.root.visible = false;
    this.dust.clear();
  }
  standBy() {
    this.sight = this.dashFocus = null;
    this.velocity.x = this.velocity.z = 0;
    this.aiming = this.jumping = false;
    this.dashLeft = this.jumpBuffer = this.hipFireTime = 0;
    this.actor.setOpacity(1);
  }
  look(input: Input, dt: number) {
    if (!input.aim || input.lookX || input.lookY || input.recenter)
      this.sight = this.dashFocus = null;
    this.yaw += input.lookX;
    this.pitch = clamp(this.pitch + input.lookY, -1.12, 1.04);
    input.lookX = input.lookY = 0;
    if (input.recenter) {
      this.yaw = Math.PI - this.heading;
      this.pitch = -0.14;
      input.recenter = false;
    }
    this.aiming = !this.ledge && input.aim;
    this.hipFireTime =
      !this.ledge && this.armed && input.fire ? 0.24 : Math.max(0, this.hipFireTime - dt);
  }
  releaseLedge() {
    if (!this.ledge) return;
    this.velocity.copy(this.ledge.inward).multiplyScalar(-1.65);
    this.velocity.y = -1.2;
    this.ledge = null;
    this.climbTime = 0;
    this.grabCooldown = 0.4;
    this.jumpBuffer = 0;
  }
  private advanceWorld() {
    this.previous.copy(this.feet);
    this.level.world.step();
    this.feet.copy(this.body.translation());
    this.feet.y -= FEET;
  }
  private stepLedge(dt: number, input: Input | undefined, x: number, z: number) {
    const ledge = this.ledge!;
    const jump = input?.jump;
    if (input) input.jump = input.dash = false;
    if (!this.climbTime && x * ledge.inward.x + z * ledge.inward.z < -0.55) {
      this.releaseLedge();
      return false;
    }
    const target = this.desired.copy(ledge.hang);
    if (jump) this.jumpBuffer = 0.14;
    const remaining = this.feet.distanceTo(ledge.hang);
    if (!this.climbTime && remaining > 0.008) {
      // Absorve a queda ao esticar os braços até a posição de apoio.
      target.lerp(this.feet, Math.max(0, 1 - (4 * dt) / remaining));
    } else if (this.jumpBuffer > 0 || this.climbTime > 0) {
      this.jumpBuffer = 0;
      this.climbTime = Math.min(1, this.climbTime + dt / 0.48);
      const t = this.climbTime;
      if (t < 0.6) target.lerp(ledge.lift, T.MathUtils.smoothstep(t, 0, 0.6));
      else target.copy(ledge.lift).lerp(ledge.stand, T.MathUtils.smoothstep(t, 0.6, 1));
      if (t === 1) {
        this.ledge = null;
        this.climbTime = 0;
        this.grounded = true;
        this.landing = 0.3;
      }
    }
    this.body.setNextKinematicTranslation({ x: target.x, y: target.y + FEET, z: target.z });
    this.advanceWorld();
    return true;
  }
  step(dt: number, input?: Input): MovementAction | undefined {
    const speed = this.aiming ? 3.15 : input?.run ? 7.45 : 4.45;
    const moveX = input?.moveX ?? 0,
      moveZ = input?.moveZ ?? 0;
    const x = moveX * Math.cos(this.yaw) + moveZ * Math.sin(this.yaw);
    const z = moveX * Math.sin(this.yaw) - moveZ * Math.cos(this.yaw);
    this.grabCooldown = Math.max(0, this.grabCooldown - dt);
    let action: MovementAction | undefined;
    if (this.ledge) {
      if (this.stepLedge(dt, input, x, z)) return this.ledge ? undefined : 'climbed';
      action = 'released';
    }
    const previousSpeed = Math.hypot(this.velocity.x, this.velocity.z);
    const alignedSpeed =
      previousSpeed > 0.01
        ? ((x * this.velocity.x + z * this.velocity.z) * speed) / previousSpeed
        : 0;
    const braking =
      this.grounded && previousSpeed > 2 ? clamp((previousSpeed - alignedSpeed) / 6, 0, 1) : 0;
    this.brake = T.MathUtils.damp(this.brake, braking, braking > this.brake ? 35 : 10, dt);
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
      action = 'jumped';
    } else if (this.jumping && !input?.jumpHeld && this.velocity.y > 3.4) {
      this.velocity.y = 3.4;
      this.jumping = false;
    }
    if (input?.dash && !this.dashUsed && this.dashCooldown <= 0) {
      this.dashVector.set(x, 0, z);
      if (this.dashVector.lengthSq() < 0.02) {
        const heading = this.weaponRaised ? Math.PI - this.yaw : this.heading;
        this.dashVector.set(Math.sin(heading), 0, Math.cos(heading));
      }
      this.dashFocus = this.aiming ? this.sight : null;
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
      this.dashLeft = Math.max(0, this.dashLeft - dt);
      this.desired.x = this.dashVector.x * 12.6;
      this.desired.z = this.dashVector.z * 12.6;
      if (!this.grounded) this.desired.y = Math.max(-1.4, this.desired.y);
    }
    this.dashBlend = T.MathUtils.damp(
      this.dashBlend,
      this.dashLeft > 0 ? 1 : 0,
      this.dashLeft > 0 ? 32 : 11,
      dt,
    );
    const fallSpeed = -this.desired.y;
    this.desired.multiplyScalar(dt);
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
    this.advanceWorld();
    this.groundVelocity.set(move.x / dt, 0, move.z / dt);
    this.landing = Math.max(0, this.landing - 3.4 * dt);
    if (!this.grounded) this.airTime += dt;
    else {
      if (this.airTime > 0.1 && fallSpeed > 2.6) {
        this.landing = 0.12 + 0.88 * T.MathUtils.smoothstep(fallSpeed, 3.2, 12);
        this.audio.play('land', 0.2 + 0.8 * this.landing);
        if (this.landing > 0.36 && this.actor.root.parent) {
          this.dust.emit(this.actor.root.parent, this.feet, this.landing);
        }
      }
      this.airTime = 0;
    }
    if (
      !this.grounded &&
      this.airTime > 0.035 &&
      this.velocity.y <= 0 &&
      this.grabCooldown === 0 &&
      Math.hypot(x, z) > 0.52 &&
      this.velocity.x * x + this.velocity.z * z > 0.6
    ) {
      const ledge = findLedge(this.level, this.feet, x, z);
      if (ledge) {
        this.ledge = ledge;
        this.heading = Math.atan2(ledge.inward.x, ledge.inward.z);
        this.velocity.set(0, 0, 0);
        this.groundVelocity.set(0, 0, 0);
        this.airTime = this.grace = this.jumpBuffer = this.dashLeft = this.dashBlend = 0;
        this.brake = this.landing = this.hipFireTime = 0;
        this.sight = this.dashFocus = null;
        this.aiming = this.jumping = false;
        this.audio.play('grab');
        return 'grabbed';
      }
    }
    if (this.weaponRaised || Math.hypot(x, z) > 0.05) {
      const angle = this.weaponRaised ? Math.PI - this.yaw : Math.atan2(x, z);
      const diff = Math.atan2(Math.sin(angle - this.heading), Math.cos(angle - this.heading));
      this.heading += diff * (1 - Math.exp(-dt * 17));
    }
    return action;
  }
  pose(alpha: number, dt: number, t: number) {
    const visual = this.actor.root;
    visual.position.lerpVectors(this.previous, this.feet, alpha);
    visual.rotation.y = this.heading;
    const sin = Math.sin(this.heading),
      cos = Math.cos(this.heading);
    this.actor.animate(dt, t, {
      forward: this.groundVelocity.x * sin + this.groundVelocity.z * cos,
      side: this.groundVelocity.x * cos - this.groundVelocity.z * sin,
      grounded: this.grounded,
      aimPitch: this.weaponRaised ? this.pitch : null,
      dash: this.dashBlend,
      brake: this.brake,
      landing: this.landing,
      climb: this.ledge ? this.climbTime : null,
    });
    this.dust.update(dt);
  }
  frame(cam: T.PerspectiveCamera, alpha: number, dt: number, t: number) {
    this.pose(alpha, dt, t);
    const visual = this.actor.root;
    const eye = this.cameraPivot.copy(visual.position).addScaledVector(Y, this.armed ? 1.46 : 1.38);
    // Amortece os degraus. Saltos e quedas continuam acompanhando o piloto.
    if (this.grounded && Number.isFinite(this.eyeHeight)) {
      this.eyeHeight = clamp(
        T.MathUtils.damp(this.eyeHeight, eye.y, 13, dt),
        eye.y - 0.22,
        eye.y + 0.15,
      );
    } else this.eyeHeight = eye.y;
    eye.y = this.eyeHeight;
    this.aimBlend = T.MathUtils.damp(this.aimBlend, this.aiming ? 1 : 0, 14, dt);
    const distance = T.MathUtils.lerp(this.armed ? 4.35 : 4.55, 2.55, this.aimBlend);
    const shoulder = this.armed
      ? clamp(cam.aspect * 0.56, 0.52, 1.35)
      : T.MathUtils.lerp(0.22, 0.62, this.aimBlend);
    if (this.dashFocus) {
      const to = this.cameraTarget.subVectors(this.dashFocus, eye);
      const range = Math.hypot(to.x, to.z);
      const offset = shoulder * this.shoulderFraction;
      // Não girar para trás quando o piloto passa por um alvo muito próximo.
      if (to.x * Math.sin(this.yaw) - to.z * Math.cos(this.yaw) < 1 || range <= offset) {
        this.dashFocus = null;
      } else {
        this.yaw = Math.atan2(to.x, -to.z) - Math.asin(offset / range);
        this.pitch = clamp(
          Math.atan2(to.y, Math.sqrt(range * range - offset * offset)),
          -1.12,
          1.04,
        );
      }
    }
    const forward = this.camForward.set(
      Math.sin(this.yaw) * Math.cos(this.pitch),
      Math.sin(this.pitch),
      -Math.cos(this.yaw) * Math.cos(this.pitch),
    );
    const right = this.camRight.set(Math.cos(this.yaw), 0, Math.sin(this.yaw));
    const delta = this.desired
      .copy(forward)
      .multiplyScalar(-distance)
      .addScaledVector(right, shoulder);
    const wanted = delta.length();
    delta.normalize();
    const fov = T.MathUtils.lerp(66, 54, this.aimBlend);
    if (Math.abs(cam.fov - fov) > 0.002) {
      cam.fov = fov;
      cam.updateProjectionMatrix();
    }
    const cameraDistance = this.boom.solve(this.level.world, eye, delta, wanted, cam, dt);
    this.shoulderFraction = cameraDistance / wanted;
    cam.position.copy(eye).addScaledVector(delta, cameraDistance);
    const target = this.cameraTarget.copy(cam.position).add(forward);
    if (!this.armed) target.lerp(eye.addScaledVector(forward, 0.38), 1 - this.aimBlend);
    cam.lookAt(this.dashFocus ?? target);
    if (this.dashLeft <= 0) this.dashFocus = null;
    cam.updateMatrixWorld();
    // Se uma parede comprimir a câmera, só o avatar perde opacidade na linha da mira.
    const shoulderClearance = this.armed
      ? T.MathUtils.smoothstep(shoulder * this.shoulderFraction, 0.27, Math.min(0.65, shoulder))
      : 1;
    const nearFade = T.MathUtils.smoothstep(cameraDistance, 0.33, 0.88);
    this.actor.setOpacity(nearFade * T.MathUtils.lerp(0.14, 1, shoulderClearance));
    visual.updateMatrixWorld(true);
  }
  dispose() {
    this.dust.dispose();
    this.scout.dispose();
    this.actor.root.removeFromParent();
    releaseObject(this.actor.root, true);
    this.level.world.removeCharacterController(this.controller);
    this.level.world.removeRigidBody(this.body);
  }
}
