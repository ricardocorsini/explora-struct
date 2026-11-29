import * as T from 'three';
import type { AirPhase } from './air-sentinel';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

const palette = {
  suit: 0xe97732,
  stripe: 0xffce69,
  ivory: 0xf0e5c9,
  dark: 0x223d42,
  joint: 0x375357,
  visor: 0x15363f,
  light: 0x8df4dc,
  teal: 0x287e79,
  signal: 0xffbe54,
  robot: 0xc05b36,
};
const material = (color: number, glow = 0) =>
  new T.MeshStandardMaterial({
    color,
    roughness: 0.7,
    metalness: 0.08,
    emissive: color,
    emissiveIntensity: glow,
  });
const m = Object.fromEntries(
  Object.entries(palette).map(([k, v]) => [k, material(v, k === 'light' ? 0.68 : 0)]),
);
const boxGeo = new T.BoxGeometry(1, 1, 1);
const ballGeo = new T.SphereGeometry(1, 18, 12);
const roundedCache = new Map<string, T.BufferGeometry>();
const triGeo = new T.CylinderGeometry(1, 1, 1, 12);
function shape(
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
function rounded(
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
function pivot(parent: T.Object3D, x: number, y: number, z: number) {
  const g = new T.Group();
  g.position.set(x, y, z);
  parent.add(g);
  return g;
}
function scoutModel(paint: Record<string, T.MeshStandardMaterial>) {
  const root = new T.Group();
  root.name = 'Drone de exploração';
  const shell = pivot(root, 0, 0, 0);
  rounded(shell, paint.teal, 0, 0, 0, 0.31, 0.17, 0.43, 0.07);
  rounded(shell, paint.ivory, 0, 0.07, -0.025, 0.28, 0.11, 0.33, 0.05);
  rounded(shell, paint.stripe, 0, 0.13, -0.04, 0.075, 0.025, 0.24, 0.012);
  rounded(shell, paint.visor, 0, -0.04, 0.2, 0.17, 0.14, 0.13, 0.05);
  shape(shell, ballGeo, paint.light, 0, -0.035, 0.26, 0.043, 0.043, 0.019);
  for (const side of [-1, 1]) {
    rounded(shell, paint.dark, side * 0.115, -0.115, 0, 0.035, 0.1, 0.23, 0.016);
    rounded(shell, paint.teal, side * 0.115, -0.16, 0, 0.065, 0.035, 0.31, 0.016);
  }
  const rim = new T.TorusGeometry(0.112, 0.024, 8, 24);
  const plume = new T.ConeGeometry(0.064, 1, 10);
  plume.translate(0, 0.5, 0);
  plume.rotateX(Math.PI);
  const glow = new T.MeshBasicMaterial({
    color: 0x7ffff0,
    transparent: true,
    opacity: 0.76,
    depthWrite: false,
  });
  const rotors: T.Object3D[] = [],
    jets: T.Mesh[] = [];
  for (const side of [-1, 1]) {
    for (const end of [-1, 1]) {
      const arm = rounded(
        shell,
        paint.dark,
        side * 0.165,
        0,
        end * 0.12,
        0.25,
        0.045,
        0.055,
        0.019,
      );
      arm.rotation.y = -side * end * 0.53;
      const pod = pivot(shell, side * 0.267, 0.014, end * 0.191);
      shape(pod, rim, paint.ivory, 0, 0.02, 0, 1, 1, 1).rotation.x = Math.PI / 2;
      const hub = pivot(pod, 0, 0.018, 0);
      for (const angle of [0, Math.PI / 2])
        shape(hub, boxGeo, paint.teal, 0, 0, 0, 0.195, 0.016, 0.031).rotation.y = angle;
      shape(hub, ballGeo, paint.light, 0, 0.012, 0, 0.027, 0.021, 0.027);
      shape(pod, triGeo, paint.dark, 0, -0.05, 0, 0.081, 0.061, 0.081);
      const jet = shape(pod, plume, glow, 0, -0.077, 0, 1, 0.24, 1);
      jet.castShadow = jet.receiveShadow = jet.visible = false;
      rotors.push(hub);
      jets.push(jet);
    }
  }
  return {
    root,
    animate(dt: number, thrust: boolean, pitch: number, bank: number, time: number) {
      shell.rotation.x = T.MathUtils.damp(shell.rotation.x, pitch, 9, dt);
      shell.rotation.z = T.MathUtils.damp(shell.rotation.z, bank, 9, dt);
      rotors.forEach((hub, i) => {
        hub.rotation.y += dt * (thrust ? 49 : 12) * (i === 0 || i === 3 ? 1 : -1);
        jets[i].visible = thrust;
        jets[i].scale.y = 0.26 + 0.045 * Math.sin(time * 31 + i);
      });
    },
  };
}
interface AvatarMotion {
  forward: number;
  side: number;
  grounded: boolean;
  aimPitch: number | null;
  dash: number;
  brake: number;
  landing: number;
  climb: number | null;
}

export function avatar() {
  const paint = Object.fromEntries(
    ['suit', 'stripe', 'ivory', 'dark', 'joint', 'visor', 'light', 'signal', 'teal'].map((key) => {
      const finish = m[key].clone();
      finish.alphaHash = true;
      return [key, finish] as const;
    }),
  );
  const finishes = Object.values(paint);
  const root = new T.Group(),
    hips = pivot(root, 0, 0.74, 0),
    body = pivot(root, 0, 0.74, 0);
  hips.name = 'Quadril';
  body.name = 'Tronco';
  const dock = pivot(body, 0, 0.32, -0.365);
  const scout = scoutModel(paint);
  rounded(body, paint.suit, 0, 0.26, 0, 0.53, 0.58, 0.36, 0.12);
  rounded(body, paint.joint, 0, 0.03, 0, 0.48, 0.16, 0.34);
  rounded(body, paint.ivory, 0, 0.43, 0.16, 0.45, 0.09, 0.08);
  rounded(body, paint.dark, 0, 0.29, -0.21, 0.41, 0.45, 0.19);
  rounded(body, paint.ivory, 0, 0.29, -0.28, 0.34, 0.28, 0.1);
  rounded(body, paint.light, 0, 0.35, -0.34, 0.2, 0.045, 0.027, 0.012);
  for (const x of [-0.18, 0.18])
    rounded(body, paint.stripe, x, 0.27, 0.16, 0.05, 0.34, 0.07, 0.014);
  const head = pivot(body, 0, 0.73, 0);
  rounded(head, paint.ivory, 0, 0, 0, 0.54, 0.45, 0.45, 0.145);
  rounded(head, paint.visor, 0, -0.015, 0.172, 0.49, 0.25, 0.15, 0.085);
  rounded(head, paint.light, 0.12, 0.035, 0.243, 0.11, 0.024, 0.012, 0.004);
  rounded(head, paint.suit, 0, 0.19, -0.015, 0.48, 0.1, 0.44, 0.04);
  rounded(head, paint.stripe, 0, 0.211, -0.014, 0.12, 0.071, 0.44, 0.025);
  for (const side of [-1, 1]) {
    shape(head, ballGeo, paint.joint, side * 0.255, -0.017, -0.015, 0.062, 0.095, 0.09);
    rounded(head, paint.signal, side * 0.3, -0.017, 0, 0.032, 0.094, 0.1, 0.015);
  }
  const legs = [-1, 1].map((s) => {
    const hip = pivot(hips, s * 0.145, -0.035, 0);
    rounded(hip, paint.dark, 0, -0.14, 0, 0.215, 0.3, 0.235, 0.065);
    const knee = pivot(hip, 0, -0.28, 0);
    rounded(knee, paint.suit, 0, -0.13, 0, 0.185, 0.28, 0.21);
    rounded(knee, paint.joint, 0, -0.307, 0.055, 0.235, 0.16, 0.34);
    rounded(knee, paint.stripe, 0, -0.25, 0.135, 0.15, 0.04, 0.12, 0.012);
    return { hip, knee };
  });
  const arms = [-1, 1].map((s) => {
    const shoulder = pivot(body, s * 0.325, 0.435, 0);
    rounded(shoulder, paint.suit, 0, -0.09, 0, 0.23, 0.25, 0.24, 0.08);
    rounded(shoulder, paint.ivory, 0, -0.04, 0.005, 0.235, 0.09, 0.245, 0.04);
    const elbow = pivot(shoulder, 0, -0.24, 0.015);
    rounded(elbow, paint.dark, 0, -0.09, 0.025, 0.155, 0.22, 0.18, 0.05);
    rounded(elbow, paint.ivory, 0, -0.2, 0.055, 0.175, 0.13, 0.2, 0.05);
    return { shoulder, elbow };
  });
  // A mão direita carrega um emissor de pulso com bobina luminosa.
  const tool = pivot(arms[0].elbow, 0, -0.19, 0.17);
  rounded(tool, paint.suit, 0, 0.015, 0.055, 0.16, 0.17, 0.3, 0.055);
  rounded(tool, paint.dark, 0, 0.015, 0.204, 0.125, 0.13, 0.1, 0.025);
  const muzzle = shape(tool, triGeo, paint.light, 0, 0.015, 0.267, 0.05, 0.035, 0.05);
  muzzle.rotation.x = Math.PI / 2;
  let stride = 0,
    lift = 0,
    opacity = 1;
  return {
    root,
    muzzle,
    dock,
    scout,
    pointEmitter(target: T.Vector3) {
      tool.lookAt(target);
    },
    setOpacity(value: number) {
      root.visible = value > 0.01;
      if (value === opacity) return;
      opacity = value;
      for (const finish of finishes) finish.opacity = value;
    },
    resetPose() {
      stride = lift = 0;
      tool.visible = true;
      hips.rotation.set(0, 0, 0);
      body.rotation.set(0, 0, 0);
      for (const leg of legs) {
        leg.hip.rotation.set(0, 0, 0);
        leg.knee.rotation.set(0, 0, 0);
      }
    },
    animate(dt: number, time: number, motion: AvatarMotion) {
      const { forward, side, grounded, aimPitch, dash, brake, landing } = motion;
      const speed = Math.hypot(forward, side);
      const walkBlend = Math.min(speed / 4, 1);
      const swingForward = forward / Math.max(4, speed);
      const swingSide = side / Math.max(4, speed);
      const follow = (value: number, target: number) => T.MathUtils.damp(value, target, 20, dt);
      tool.visible = motion.climb == null;
      if (motion.climb != null) {
        const t = motion.climb;
        const rise = T.MathUtils.smoothstep(t, 0, 0.6);
        const over = T.MathUtils.smoothstep(t, 0.6, 1);
        const tuck = Math.sin(t * Math.PI);
        hips.position.y = body.position.y = 0.74 - 0.18 * tuck;
        hips.rotation.y = body.rotation.z = 0;
        body.rotation.x = 0.22 * tuck;
        for (const [i, { shoulder, elbow }] of arms.entries()) {
          // Empurra a borda com as mãos enquanto os ombros passam acima dela.
          shoulder.rotation.x = -2.2 + 2.17 * rise - 0.2 * over;
          elbow.rotation.x = -0.32 - 0.78 * Math.sin(rise * Math.PI);
          legs[i].hip.rotation.set(-0.24 - tuck * (i ? 0.7 : 1.28), 0, 0);
          legs[i].knee.rotation.x = 0.43 + 1.05 * tuck;
        }
        return;
      }
      stride += Math.min(speed, 8) * dt * 2.15;
      lift = follow(lift, aimPitch === null ? 0 : 1);
      const walk = Math.sin(stride);
      const crouch = 0.1 * dash + 0.085 * brake + 0.16 * landing;
      hips.position.y =
        0.74 - crouch + (grounded ? Math.abs(Math.cos(stride)) * 0.035 * walkBlend : 0);
      body.position.y = hips.position.y + 0.007 * Math.sin(time * 2);
      hips.rotation.y = follow(hips.rotation.y, swingSide * swingForward * 0.4);
      body.rotation.x = follow(
        body.rotation.x,
        swingForward * (0.1 + dash * 0.27 - brake * 0.27) +
          landing * 0.18 -
          (aimPitch ?? 0) * lift * 0.46,
      );
      body.rotation.z = follow(body.rotation.z, -swingSide * (0.06 + 0.27 * dash - 0.17 * brake));
      legs.forEach(({ hip, knee }, i) => {
        const s = i === 0 ? 1 : -1;
        const step = walk * s;
        const reach = grounded ? -step * 0.68 * swingForward : s * -0.52;
        hip.rotation.x = follow(hip.rotation.x, reach - crouch * 2.8 - s * dash * 0.16);
        hip.rotation.z = follow(
          hip.rotation.z,
          step * swingSide * 0.55 - s * (0.05 * lift + 0.16 * dash),
        );
        knee.rotation.x = follow(
          knee.rotation.x,
          grounded ? Math.max(0, -step) * 0.7 * walkBlend + crouch * 5.6 : 0.68,
        );
        const swing = step * 0.48 * swingForward - 0.11;
        arms[i].shoulder.rotation.x =
          i === 0 ? T.MathUtils.lerp(swing, -1.12, lift) : swing - 0.15 * dash;
        arms[i].elbow.rotation.x = i === 0 ? T.MathUtils.lerp(-0.32, -0.3, lift) : -0.32;
      });
      const armPitch = arms[0].shoulder.rotation.x + arms[0].elbow.rotation.x + body.rotation.x;
      tool.rotation.set(-armPitch * lift, 0, 0);
    },
  };
}
export function drone() {
  const root = new T.Group(),
    chassis = pivot(root, 0, 0.9, 0);
  rounded(chassis, m.dark, 0, 0, 0, 0.79, 0.47, 0.63, 0.16);
  rounded(chassis, m.ivory, 0, 0.13, -0.04, 0.87, 0.3, 0.67, 0.12);
  rounded(chassis, m.robot, 0, 0.24, 0.0, 0.58, 0.15, 0.53, 0.07);
  rounded(chassis, m.visor, 0, 0.052, 0.301, 0.63, 0.19, 0.11, 0.045);
  const eye = material(0xff6941, 0.9);
  rounded(chassis, eye, 0, 0.064, 0.366, 0.37, 0.052, 0.023, 0.014);
  const fins = [-1, 1].map((s) => {
    const p = pivot(chassis, s * 0.49, -0.045, 0);
    shape(p, triGeo, m.dark, 0, 0, 0, 0.225, 0.12, 0.225);
    shape(p, triGeo, m.stripe, 0, 0.076, 0, 0.225, 0.05, 0.225);
    return shape(p, boxGeo, m.joint, 0, 0.12, 0, 0.44, 0.034, 0.07);
  });
  for (const s of [-1, 1])
    rounded(chassis, m.robot, s * 0.26, -0.235, -0.05, 0.13, 0.23, 0.36, 0.05);
  return {
    root,
    eye,
    animate(t: number, stun: boolean) {
      chassis.position.y = stun ? 0.39 : 0.92 + 0.09 * Math.sin(2.6 * t);
      chassis.rotation.z = stun ? 0.19 : Math.sin(3 * t) * 0.035;
      fins.forEach((f, i) => {
        f.rotation.y = t * (stun ? 1 : 20) * (i ? -1 : 1);
      });
    },
  };
}
export function airborneModel() {
  const root = new T.Group();
  root.name = 'Sentinela de rasante';
  const shell = pivot(root, 0, 0, 0);
  const light = material(0xffab43, 1.2);
  rounded(shell, m.dark, 0, 0, 0, 0.42, 0.21, 0.62, 0.09);
  const core = shape(shell, ballGeo, light, 0, 0.1, 0, 0.16, 0.14, 0.19);
  const wings = [-1, 1].map((side) => {
    const wing = pivot(shell, side * 0.12, 0.1, 0);
    const blade = rounded(wing, m.robot, side * 0.16, 0, -0.05, 0.42, 0.1, 0.28, 0.045);
    blade.rotation.y = side * 0.44;
    rounded(wing, light, side * 0.28, 0, -0.13, 0.1, 0.07, 0.15, 0.027);
    return wing;
  });
  rounded(shell, light, 0, -0.015, 0.3, 0.27, 0.065, 0.045, 0.02);
  return {
    root,
    animate(t: number, phase: AirPhase) {
      const open = phase === 'turn',
        warning = phase === 'warning',
        off = phase === 'stunned';
      const color = off ? 0x597574 : open ? 0x72ffde : warning ? 0xff4934 : 0xffac43;
      light.color.setHex(color);
      light.emissive.setHex(color);
      light.emissiveIntensity = warning
        ? 1.5 + 1.1 * Math.sin(t * 24)
        : off
          ? 0.12
          : open
            ? 2
            : 0.7;
      core.scale.set(open ? 0.22 : 0.13, open ? 0.22 : 0.1, 0.19);
      shell.position.y = phase === 'patrol' ? Math.sin(t * 3.4) * 0.045 : 0;
      shell.rotation.x = phase === 'dive' ? 0.18 : off ? -0.25 : 0;
      shell.rotation.z = open ? 0.34 : off ? -0.43 : 0;
      wings.forEach((wing, i) => {
        wing.rotation.z = (i ? 1 : -1) * (open ? 0.83 : warning ? -0.31 : 0.1);
      });
    },
  };
}
export function relay(index: number) {
  const root = new T.Group();
  shape(root, triGeo, m.dark, 0, 0.12, 0, 0.44, 0.24, 0.44);
  shape(root, triGeo, m.joint, 0, 0.5, 0, 0.19, 0.7, 0.19);
  shape(root, triGeo, m.stripe, 0, 0.62, 0, 0.21, 0.09, 0.21);
  const ring = pivot(root, 0, 1.24, 0),
    crystal = material(0xffb43f, 0.85);
  const hoop = new T.Mesh(new T.TorusGeometry(0.43, 0.057, 8, 24), m.ivory);
  ring.add(hoop);
  const core = new T.Mesh(new T.OctahedronGeometry(0.29), crystal);
  core.scale.y = 1.28;
  ring.add(core);
  return {
    root,
    crystal,
    animate(time: number, on: boolean) {
      ring.rotation.y = time * 0.86 + index;
      core.rotation.y = -time * 1.8;
      core.position.y = 0.035 * Math.sin(time * 3 + index);
      const s = on ? 0.68 : 1 + Math.sin(time * 3) * 0.05;
      core.scale.set(s, s * 1.28, s);
    },
  };
}
export function sign(text: string, size: number) {
  const can = document.createElement('canvas');
  can.width = 640;
  can.height = 90;
  const c = can.getContext('2d')!;
  c.fillStyle = '#1f464b';
  c.fillRect(0, 0, 640, 90);
  c.fillStyle = '#efab4b';
  c.fillRect(0, 0, 17, 90);
  c.fillStyle = '#fff1cf';
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.font = 'bold 55px sans-serif';
  c.fillText(text, 336, 49, 565);
  const texture = new T.CanvasTexture(can);
  texture.colorSpace = T.SRGBColorSpace;
  return new T.Mesh(
    new T.PlaneGeometry(size * 2.7, size * 0.38),
    new T.MeshStandardMaterial({ map: texture, roughness: 0.9 }),
  );
}

export function releaseObject(root: T.Object3D, keepShared = false) {
  const materials = new Set<T.Material>(),
    geos = new Set<T.BufferGeometry>(),
    textures = new Set<T.Texture>();
  root.traverse((obj) => {
    if (obj instanceof T.Mesh || obj instanceof T.Line || obj instanceof T.Points) {
      geos.add(obj.geometry);
      for (const mat of Array.isArray(obj.material) ? obj.material : [obj.material])
        materials.add(mat);
    }
  });
  const sharedGeo = new Set<T.BufferGeometry>([boxGeo, ballGeo, triGeo, ...roundedCache.values()]);
  for (const g of geos) if (!keepShared || !sharedGeo.has(g)) g.dispose();
  for (const mat of materials) {
    if (keepShared && Object.values(m).includes(mat as T.MeshStandardMaterial)) continue;
    for (const value of Object.values(mat)) if (value instanceof T.Texture) textures.add(value);
    mat.dispose();
  }
  for (const tex of textures) {
    const img = tex.source?.data;
    if (typeof ImageBitmap !== 'undefined' && img instanceof ImageBitmap) img.close();
    tex.dispose();
  }
}
