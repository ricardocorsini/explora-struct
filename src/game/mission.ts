import * as T from 'three';
import R from '@dimforge/rapier3d-compat';
import { AirSentinel, findAirPatrol } from './air-sentinel';
import { drone, relay, releaseObject } from './art';
import { route, safeFloor, type Level } from './level';
import type { Player } from './player';
import type { AudioFX } from './audio';

interface Bot {
  art: ReturnType<typeof drone>;
  patrol: T.Vector3[];
  index: number;
  path: T.Vector3[];
  repath: number;
  stun: number;
  chasing: boolean;
}
interface Beacon {
  art: ReturnType<typeof relay>;
  on: boolean;
}
interface Target {
  point: T.Vector3;
  distance: number;
  robot?: Bot;
  flyer?: AirSentinel;
  beacon?: Beacon;
}
interface Beam {
  mesh: T.Mesh<T.CylinderGeometry, T.MeshBasicMaterial>;
  flash: T.Mesh<T.IcosahedronGeometry, T.MeshBasicMaterial>;
  life: number;
}
const up = new T.Vector3(0, 1, 0),
  down = new T.Vector3(0, -1, 0),
  beamGeo = new T.CylinderGeometry(1, 1, 1, 8),
  flashGeo = new T.IcosahedronGeometry(1, 0);
export const scanRange = 30;
const scanDuration = 12;
export function scanElevation(delta: number) {
  if (Math.abs(delta) < 0.75) return 'à altura do piloto';
  const metres = Math.abs(delta).toFixed(1).replace('.', ',');
  return metres + (delta > 0 ? ' m acima do piloto' : ' m abaixo do piloto');
}
export class Mission {
  readonly root = new T.Group();
  private objectives = new T.Group();
  readonly flyer: AirSentinel | null;
  readonly bots: Bot[] = [];
  readonly beacons: Beacon[] = [];
  hearts = 3;
  count = 0;
  complete = false;
  private beams: Beam[] = [];
  private cooldown = 0;
  private markedRelay = -1;
  private markTime = 0;
  private waveTime = 0;
  private readonly wave = new T.Mesh(new T.RingGeometry(0.94, 1, 64),
    new T.MeshBasicMaterial({ color: 0x8dfff0, side: T.DoubleSide, transparent: true, depthWrite: false }));
  private immunity = 1.7;
  private readonly sphere = new T.Sphere();
  private readonly ray = new T.Ray();
  private readonly origin = new T.Vector3();
  private readonly dir = new T.Vector3();
  private readonly point = new T.Vector3();
  constructor(
    private level: Level,
    private audio: AudioFX,
    private tell: (s: string) => void,
  ) {
    this.wave.rotation.x = -Math.PI / 2;
    this.wave.visible = false;
    this.objectives.add(this.wave);
    this.root.add(this.objectives);
    const airPatrol = findAirPatrol(level);
    this.flyer = airPatrol ? new AirSentinel(level.terrain, airPatrol, audio) : null;
    if (this.flyer) this.objectives.add(this.flyer.art.root);
    level.layout.relays.forEach((p, i) => {
      const art = relay(i);
      art.root.position.copy(p);
      this.objectives.add(art.root);
      this.beacons.push({ art, on: false });
    });
    for (const patrol of level.layout.patrols) {
      if (!patrol.length) continue;
      const art = drone();
      art.root.position.copy(patrol[0]);
      this.objectives.add(art.root);
      this.bots.push({
        art,
        patrol,
        index: patrol.length > 1 ? 1 : 0,
        path: [],
        repath: 0,
        stun: 0,
        chasing: false,
      });
    }
  }
  showObjectives(visible: boolean) {
    this.objectives.visible = visible;
  }
  nearestRelay(origin: T.Vector3, range = Infinity) {
    let index = -1, best = range * range;
    for (const [i, beacon] of this.beacons.entries()) {
      if (beacon.on) continue;
      const distance = origin.distanceToSquared(beacon.art.root.position);
      if (distance <= best) {
        index = i;
        best = distance;
      }
    }
    return index;
  }
  get scannedRelay() {
    return this.markTime > 0 && !this.beacons[this.markedRelay]?.on ? this.markedRelay : -1;
  }
  scan(origin: T.Vector3) {
    if (!this.objectives.visible || this.complete) return;
    this.audio.play('scan');
    this.wave.position.copy(origin);
    this.waveTime = 0.65;
    this.wave.visible = true;
    this.wave.scale.setScalar(0.5);
    this.wave.material.opacity = 0.8;
    const index = this.nearestRelay(origin, scanRange);
    if (index < 0) {
      this.tell('Nenhum relé pendente a até ' + scanRange + ' m do drone.');
      return;
    }
    this.markedRelay = index;
    this.markTime = scanDuration;
    this.tell('Relé ' + (index + 1) + ' marcado por ' + scanDuration + ' s.');
  }
  reset() {
    this.markedRelay = -1;
    this.markTime = this.waveTime = 0;
    this.wave.visible = false;
    this.count = 0;
    this.hearts = 3;
    this.complete = false;
    this.cooldown = 0;
    this.immunity = 1.7;
    this.clearBeams();
    this.flyer?.reset();
    this.beacons.forEach((b) => {
      b.on = false;
      b.art.crystal.color.setHex(0xffb43f);
      b.art.crystal.emissive.setHex(0xffb43f);
    });
    this.bots.forEach((bot) => {
      bot.stun = bot.repath = 0;
      bot.chasing = false;
      bot.path = [];
      bot.index = bot.patrol.length > 1 ? 1 : 0;
      bot.art.root.position.copy(bot.patrol[0]);
      bot.art.eye.color.setHex(0xff6941);
      bot.art.eye.emissive.setHex(0xff6941);
    });
  }
  private stepBot(bot: Bot, player: Player, dt: number) {
    if (bot.stun > 0) {
      bot.stun -= dt;
      if (bot.stun <= 0) {
        bot.art.eye.color.setHex(0xff6941);
        bot.art.eye.emissive.setHex(0xff6941);
      }
      return;
    }
    const p = bot.art.root.position,
      dist = p.distanceTo(player.feet),
      w = this.level.terrain;
    bot.repath -= dt;
    if (bot.repath <= 0) {
      bot.repath = 0.65 + this.bots.indexOf(bot) * 0.052;
      const d = this.dir.subVectors(player.feet, p);
      const line = new R.Ray(this.origin.copy(p).addScaledVector(up, 0.84), d.normalize());
      const wall = w.castRay(line, Math.max(0.001, dist), false);
      const chase =
        dist < 7.2 && Math.abs(player.feet.y - p.y) < 2.1 && (wall < 0 || wall > dist - 0.25);
      let path = chase ? route(this.level.query, p, player.feet) : [];
      bot.chasing = path.length > 0;
      if (!bot.chasing) {
        const goal = bot.patrol[bot.index];
        if (p.distanceTo(goal) < 0.62) bot.index = (bot.index + 1) % bot.patrol.length;
        path = route(this.level.query, p, bot.patrol[bot.index]);
      }
      bot.path = path;
      while (bot.path.length && bot.path[0].distanceTo(p) < 0.25) bot.path.shift();
    }
    const next = bot.path[0];
    if (next) {
      const direction = this.dir.subVectors(next, p),
        len = direction.length(),
        amount = Math.min(len, dt * (bot.chasing ? 1.8 : 0.94));
      if (len > 0.001) {
        p.addScaledVector(direction, amount / len);
        if (direction.x * direction.x + direction.z * direction.z > 0.0001)
          bot.art.root.rotation.y = Math.atan2(direction.x, direction.z);
      }
      if (len < 0.18) bot.path.shift();
      const floor = w.castRay(new R.Ray({ x: p.x, y: p.y + 0.37, z: p.z }, down), 0.79, true);
      if (floor >= 0) p.y += 0.37 - floor;
    }
    if (dist < 0.83 && this.immunity <= 0) {
      const dir = this.dir.subVectors(player.feet, p).normalize();
      const wall = w.castRay(
        new R.Ray(this.origin.copy(p).addScaledVector(up, 0.7), dir),
        dist,
        false,
      );
      if (wall >= 0 && wall < dist - 0.1) return;
      this.hitPilot(player, dir);
    }
  }
  private hitPilot(player: Player, direction: T.Vector3) {
    if (this.immunity > 0) return;
    const piloting = player.scout.active;
    if (piloting) player.scout.recall();
    this.hearts--;
    this.immunity = 2;
    this.audio.play('hit');
    if (this.hearts === 0) {
      this.revive(player);
      this.tell('Energia restaurada no ponto de retorno.');
    } else {
      player.releaseLedge();
      player.velocity.addScaledVector(direction, 5.4);
      this.tell(
        piloting
          ? 'Uma sentinela atingiu o piloto. Drone recolhido.'
          : 'Contato com sentinela. Use o pulso para desativá-la.',
      );
    }
  }
  revive(player: Player) {
    player.reset(true);
    this.hearts = 3;
    this.immunity = 3;
  }
  private trace(origin: T.Vector3, dir: T.Vector3, max: number): Target {
    const hit = this.level.terrain.castRay(new R.Ray(origin, dir), max, false);
    let distance = hit >= 0 ? hit : max,
      robot: Bot | undefined,
      flyer: AirSentinel | undefined,
      beacon: Beacon | undefined;
    if (!this.objectives.visible) return { distance, point: origin.clone().addScaledVector(dir, distance) };
    this.ray.set(origin, dir);
    for (const b of this.bots) {
      if (b.stun > 0) continue;
      this.sphere.center.copy(b.art.root.position).addScaledVector(up, 0.92);
      this.sphere.radius = 0.57;
      if (this.ray.intersectSphere(this.sphere, this.point)) {
        const d = origin.distanceTo(this.point);
        if (d < distance) {
          distance = d;
          robot = b;
          beacon = undefined;
        }
      }
    }
    if (this.flyer && this.flyer.phase !== 'stunned') {
      this.sphere.center.copy(this.flyer.art.root.position);
      this.sphere.radius = 0.49;
      if (this.ray.intersectSphere(this.sphere, this.point)) {
        const d = origin.distanceTo(this.point);
        if (d < distance) {
          distance = d;
          flyer = this.flyer;
          robot = undefined;
        }
      }
    }
    for (const b of this.beacons) {
      if (b.on) continue;
      this.sphere.center.copy(b.art.root.position).addScaledVector(up, 1.24);
      this.sphere.radius = 0.51;
      if (this.ray.intersectSphere(this.sphere, this.point)) {
        const d = origin.distanceTo(this.point);
        if (d < distance) {
          distance = d;
          beacon = b;
          robot = undefined;
          flyer = undefined;
        }
      }
    }
    return { distance, point: origin.clone().addScaledVector(dir, distance), robot, flyer, beacon };
  }
  private pulsePath(player: Player, target: T.Vector3): { origin: T.Vector3; hit: Target } {
    const muzzle = player.actor.muzzle.getWorldPosition(new T.Vector3());
    const chest = this.origin.copy(player.actor.root.position).addScaledVector(up, 1.16);
    const barrel = this.dir.subVectors(muzzle, chest);
    const reach = barrel.length();
    // Com a mão encostada na estrutura, o emissor pode ultrapassar uma face fina.
    const wall =
      reach > 0.001
        ? this.level.terrain.castRay(new R.Ray(chest, barrel.normalize()), reach, false)
        : -1;
    if (wall >= 0) {
      const point = chest.clone().addScaledVector(barrel, wall);
      const origin = muzzle.copy(chest).addScaledVector(barrel, Math.max(0, wall - 0.14));
      return { origin, hit: { point, distance: wall } };
    }
    const dir = this.dir.subVectors(target, muzzle);
    const length = dir.length();
    const hit =
      length > 0.001
        ? this.trace(muzzle, dir.normalize(), Math.min(58, length + 0.065))
        : { point: target, distance: 0 };
    return { origin: muzzle, hit };
  }
  aim(cam: T.PerspectiveCamera, player: Player, fire: boolean) {
    const look = cam.getWorldDirection(new T.Vector3());
    const throughCrosshair = this.trace(cam.position, look, 58);
    player.setSight(throughCrosshair.distance < 58 ? throughCrosshair.point : null);
    if (player.weaponRaised) player.actor.pointEmitter(throughCrosshair.point);
    const { origin, hit } = this.pulsePath(player, throughCrosshair.point);
    if (fire && this.cooldown <= 0) {
      this.cooldown = 0.24;
      this.audio.play('pulse');
      this.beam(origin, hit.point);
      if (hit.robot) {
        const bot = hit.robot;
        bot.stun = 5.5;
        bot.path = [];
        bot.repath = 0;
        bot.art.eye.color.setHex(0x77e0da);
        bot.art.eye.emissive.setHex(0x77e0da);
        this.audio.play('robot');
        this.tell('Sentinela desativada por 5 segundos.');
      }
      if (hit.flyer?.stun()) {
        this.audio.play('robot');
        this.tell('Sentinela de rasante desativada.');
      } else if (hit.flyer) this.audio.play('shield', 0.32);
      if (hit.beacon) {
        if (hit.distance > 11.5) this.tell('Aproxime-se do relé para energizá-lo.');
        else {
          const b = hit.beacon;
          b.on = true;
          b.art.crystal.color.setHex(0x58f2cc);
          b.art.crystal.emissive.setHex(0x58f2cc);
          this.count++;
          const point = player.grounded
            ? safeFloor(this.level.world, player.feet, this.level.terrain)
            : null;
          if (point) player.checkpoint.copy(point);
          this.complete = this.count === this.beacons.length;
          if (!this.complete) this.audio.play('relay');
          this.tell('Relé ativado · ' + this.count + ' / ' + this.beacons.length);
        }
      }
    }
    return !!hit.robot || !!hit.beacon || hit.flyer?.phase === 'turn';
  }
  step(dt: number, player: Player) {
    this.markTime = Math.max(0, this.markTime - dt);
    if (this.waveTime > 0) {
      this.waveTime = Math.max(0, this.waveTime - dt);
      const fraction = this.waveTime / 0.65;
      this.wave.scale.setScalar(0.5 + 4 * (1 - fraction));
      this.wave.material.opacity = fraction * 0.8;
      this.wave.visible = this.waveTime > 0;
    }
    this.immunity = Math.max(0, this.immunity - dt);
    for (const bot of this.bots) this.stepBot(bot, player, dt);
    this.flyer?.step(dt, player, direction => this.hitPilot(player, direction));
  }
  private beam(start: T.Vector3, end: T.Vector3) {
    const material = new T.MeshBasicMaterial({
      color: 0xa5fff2,
      transparent: true,
      opacity: 1,
      depthWrite: false,
      toneMapped: false,
    });
    const mesh = new T.Mesh(beamGeo, material);
    const delta = end.clone().sub(start);
    mesh.position.copy(start).lerp(end, 0.5);
    mesh.scale.set(0.036, delta.length(), 0.036);
    if (delta.lengthSq()) mesh.quaternion.setFromUnitVectors(up, delta.normalize());
    const flash = new T.Mesh(
      flashGeo,
      new T.MeshBasicMaterial({
        color: 0xffe49d,
        wireframe: true,
        transparent: true,
        depthWrite: false,
      }),
    );
    flash.scale.setScalar(0.07);
    flash.position.copy(end);
    this.root.add(mesh, flash);
    this.beams.push({ mesh, flash, life: 0.17 });
  }
  private removeBeam(b: Beam) {
    this.root.remove(b.mesh, b.flash);
    b.mesh.material.dispose();
    b.flash.material.dispose();
  }
  private clearBeams() {
    for (const b of this.beams) this.removeBeam(b);
    this.beams = [];
  }
  frame(time: number, dt: number) {
    this.cooldown = Math.max(0, this.cooldown - dt);
    if (this.objectives.visible) {
      this.flyer?.art.animate(time, this.flyer.phase);
      this.bots.forEach((b, i) => b.art.animate(time + 1.4 * i, b.stun > 0));
      this.beacons.forEach((b) => b.art.animate(time, b.on));
    }
    for (let i = this.beams.length - 1; i >= 0; i--) {
      const b = this.beams[i];
      b.life -= dt;
      if (b.life <= 0) {
        this.removeBeam(b);
        this.beams.splice(i, 1);
      } else {
        b.mesh.material.opacity = b.life / 0.17;
        b.flash.material.opacity = b.life / 0.17;
        b.flash.scale.setScalar(0.08 + (0.17 - b.life) * 2.5);
      }
    }
  }
  dispose() {
    this.clearBeams();
    this.root.removeFromParent();
    releaseObject(this.root, true);
  }
}
