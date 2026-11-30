import * as T from 'three';
import type { AirPatrol } from './air-sentinel';
import type { CutSize } from './types';
import { makeCut, type CutTarget } from './cutter';
import { structuralMesh, watchStructure, type StructuralDamage } from './damage';
import R from '@dimforge/rapier3d-compat';
import { getRandomSeed, init, NavMesh, NavMeshQuery, Raw, setRandomSeed } from 'recast-navigation';
import { generateSoloNavMesh } from 'recast-navigation/generators';
import { releaseObject, sign } from './art';
import { MAX_TRIANGLES } from '../import/units';
import type { ModelScene } from './model-scene';
import type { MapPoint } from './minimap';
import { makeTutorialPier, type TutorialPier } from './tutorial-pier';

export const RADIUS = 0.3,
  HALF = 0.53,
  FEET = RADIUS + HALF;
export const FIXED = 1 / 60;
const identity = { x: 0, y: 0, z: 0, w: 1 },
  down = new T.Vector3(0, -1, 0),
  floorLift = 0.022;

export interface Layout {
  spawn: T.Vector3;
  yaw: number;
  relays: T.Vector3[];
  patrols: T.Vector3[][];
  airPatrol?: AirPatrol;
}
export interface Level {
  model: T.Group;
  inspectionRoot: T.Group;
  ifcFaceOwners?: ModelScene['asset']['ifcFaceOwners'];
  box: T.Box3;
  world: R.World;
  terrain: R.Collider;
  nav?: NavMesh;
  query?: NavMeshQuery;
  layout: Layout;
  title: string;
  original: boolean;
  authored: boolean;
  spawnAccepted: boolean;
  practice?: TutorialPier;
  measureDamage: () => StructuralDamage;
  cuttable: T.Mesh[];
  readonly hasCuts: boolean;
  cut: (target: CutTarget, size: CutSize) => boolean;
  dispose: () => void;
}
let initialized: Promise<unknown> | undefined;
export function initEngines() {
  return (initialized ??= Promise.all([R.init(), init()]).catch((err) => {
    initialized = undefined;
    throw err;
  }));
}
function collidable(obj: T.Object3D) {
  return obj instanceof T.Mesh && obj.visible && !obj.userData.decorativo;
}
function geometryData(root: T.Object3D, materialOnly = false, allowEmpty = false, extra?: T.Object3D) {
  const meshes: T.Mesh[] = [];
  let verts = 0,
    triIndices = 0;
  function gather(obj: T.Object3D) {
    if (!collidable(obj) || (materialOnly && !structuralMesh(obj))) return;
    const mesh = obj as T.Mesh,
      p = mesh.geometry.attributes.position;
    if (!p) return;
    if (mesh instanceof T.SkinnedMesh)
      throw Error('Use uma estrutura estática, sem malhas com esqueleto.');
    const n = mesh instanceof T.InstancedMesh ? mesh.count : 1;
    verts += p.count * n;
    triIndices += (mesh.geometry.index?.count ?? p.count) * n;
    if (triIndices > 3 * MAX_TRIANGLES || verts > 3 * MAX_TRIANGLES)
      throw Error('O modelo excede 400 mil triângulos. Simplifique a malha e exporte novamente.');
    meshes.push(mesh);
  }
  root.traverseVisible(gather);
  extra?.traverseVisible(gather);
  if (!materialOnly && !allowEmpty && (!verts || !triIndices))
    throw Error('O modelo não contém superfícies triangulares para jogar.');
  const positions = new Float32Array(verts * 3),
    indices = new Uint32Array(triIndices);
  const M = new T.Matrix4(),
    v = new T.Vector3();
  let base = 0,
    j = 0;
  for (const mesh of meshes) {
    const g = mesh.geometry,
      p = g.attributes.position,
      ix = g.index;
    for (let inst = 0; inst < (mesh instanceof T.InstancedMesh ? mesh.count : 1); inst++) {
      if (mesh instanceof T.InstancedMesh) {
        mesh.getMatrixAt(inst, M);
        M.premultiply(mesh.matrixWorld);
      } else M.copy(mesh.matrixWorld);
      for (let i = 0; i < p.count; i++) {
        v.fromBufferAttribute(p, i).applyMatrix4(M);
        if (!Number.isFinite(v.x + v.y + v.z))
          throw Error('O modelo contém coordenadas inválidas.');
        v.toArray(positions, (base + i) * 3);
      }
      const mirror = M.determinant() < 0;
      for (let i = 0; i < (ix?.count ?? p.count); i += 3) {
        const a = ix ? ix.getX(i) : i,
          b = ix ? ix.getX(i + 1) : i + 1,
          c = ix ? ix.getX(i + 2) : i + 2;
        if (a >= p.count || b >= p.count || c >= p.count)
          throw Error('A malha contém um índice de vértice inválido.');
        indices[j++] = base + a;
        indices[j++] = base + (mirror ? c : b);
        indices[j++] = base + (mirror ? b : c);
      }
      base += p.count;
    }
  }
  return { positions, indices };
}
export function safeFloor(world: R.World, candidate: T.Vector3, terrain: R.Collider) {
  const ray = new R.Ray({ x: candidate.x, y: candidate.y + 0.37, z: candidate.z }, down);
  const hit = terrain.castRayAndGetNormal(ray, 0.9, true);
  if (!hit || hit.normal.y < 0.63) return null;
  const feet = new T.Vector3(candidate.x, ray.origin.y - hit.timeOfImpact + floorLift, candidate.z);
  const headroom = world.intersectionWithShape(
    { x: feet.x, y: feet.y + FEET + 0.075, z: feet.z },
    identity,
    new R.Capsule(HALF, RADIUS),
    undefined,
    undefined,
    undefined,
    undefined,
    (c) => c.handle === terrain.handle,
  );
  if (headroom) return null;
  for (const [dx, dz] of [
    [0.22, 0],
    [-0.22, 0],
    [0, 0.22],
    [0, -0.22],
  ]) {
    const to = terrain.castRay(
      new R.Ray({ x: feet.x + dx, y: feet.y + 0.34, z: feet.z + dz }, down),
      0.78,
      true,
    );
    if (to < 0) return null;
  }
  return feet;
}

export function ifcStoreySpawn(
  { asset, box }: ModelScene, world: R.World, terrain: R.Collider, storeyId: number, at?: MapPoint,
) {
  const spatial = asset.ifcSpatial;
  const storey = spatial?.storeys.find((item) => item.expressId === storeyId);
  if (!spatial || !storey) throw Error('O pavimento escolhido não foi encontrado no IFC.');
  const floors = new Set<number>();
  const floorClass = /^Ifc(Slab|Covering|Plate|Stair|StairFlight|Ramp|RampFlight)(StandardCase|ElementedCase)?$/i;
  for (const element of spatial.elements) {
    if (element.storeyId === storeyId && floorClass.test(element.ifcClass ?? ''))
      floors.add(element.expressId);
  }
  const options: { point: T.Vector3; area: number }[] = [];
  const a = new T.Vector3(), b = new T.Vector3(), c = new T.Vector3(), normal = new T.Vector3();
  const ab = new T.Vector3(), ac = new T.Vector3(), contact = new T.Vector3();
  const ray = at && new T.Ray(new T.Vector3(at.x, box.max.y + 1, at.z), down);
  asset.content.updateWorldMatrix(true, true);
  for (const [mesh, owners] of asset.ifcFaceOwners ?? []) {
    const ix = mesh.geometry.index;
    const count = ix?.count ?? mesh.geometry.getAttribute('position').count;
    const vertex = (i: number, point: T.Vector3) =>
      mesh.getVertexPosition(ix ? ix.getX(i) : i, point).applyMatrix4(mesh.matrixWorld);
    for (let i = 0; i < owners.length; i += 2) {
      if (!floors.has(owners[i + 1])) continue;
      const end = Math.min(count, (owners[i + 2] ?? count / 3) * 3);
      for (let j = owners[i] * 3; j < end; j += 3) {
        vertex(j, a);
        vertex(j + 1, b);
        vertex(j + 2, c);
        normal.crossVectors(ab.subVectors(b, a), ac.subVectors(c, a));
        const area = normal.length() / 2;
        if (area < 0.0001 || normal.y < area * 1.4) continue;
        const point = ray ? ray.intersectTriangle(a, b, c, true, contact)?.clone()
          : a.clone().add(b).add(c).multiplyScalar(1 / 3);
        if (point) options.push({ point, area });
      }
    }
  }
  options.sort(at ? (a, b) => b.point.y - a.point.y : (a, b) => b.area - a.area);
  for (const { point } of options.slice(0, 250)) {
    const feet = safeFloor(world, point, terrain);
    // O raio do validador é mais longo que a tolerância. Não aceite um piso vizinho.
    if (feet && Math.abs(feet.y - floorLift - point.y) < 0.02) return feet;
  }
  if (at) throw Error('O ponto marcado não tem piso caminhável com espaço livre em “' + storey.name + '”.');
  throw Error('O pavimento “' + storey.name + '” não tem um piso associado com espaço livre para o personagem.');
}

export function minimapSpawn(
  scene: ModelScene, world: R.World, terrain: R.Collider, at: MapPoint, storeyId?: number,
) {
  if (storeyId !== undefined) return ifcStoreySpawn(scene, world, terrain, storeyId, at);
  const floor = scene.floorCandidate(new T.Raycaster(new T.Vector3(at.x, scene.box.max.y + 1, at.z), down));
  const spawn = floor && safeFloor(world, floor, terrain);
  if (floor && spawn && Math.abs(spawn.y - floorLift - floor.y) < 0.02) return spawn;
  throw Error('O ponto marcado no minimapa não tem piso caminhável com espaço livre.');
}

function autoSpawn(
  world: R.World,
  terrain: R.Collider,
  positions: Float32Array,
  indices: Uint32Array,
  box: T.Box3,
  query?: NavMeshQuery,
) {
  const a = new T.Vector3(),
    b = new T.Vector3(),
    c = new T.Vector3(),
    normal = new T.Vector3(),
    center = new T.Vector3();
  const options: { point: T.Vector3; rank: number }[] = [];
  const centerOfModel = box.getCenter(new T.Vector3()),
    scale = Math.max(1, box.max.y - box.min.y);
  for (let i = 0; i < indices.length; i += 3) {
    a.fromArray(positions, indices[i] * 3);
    b.fromArray(positions, indices[i + 1] * 3);
    c.fromArray(positions, indices[i + 2] * 3);
    center
      .copy(a)
      .add(b)
      .add(c)
      .multiplyScalar(1 / 3);
    normal.crossVectors(b.sub(a), c.sub(a));
    const area = normal.length() / 2;
    if (area < 0.0001 || normal.y < area * 1.4) continue;
    const rank =
      Math.min(7, Math.log1p(area)) * 2 -
      ((center.y - box.min.y) / scale) * 3 -
      0.001 * Math.hypot(center.x - centerOfModel.x, center.z - centerOfModel.z);
    options.push({ point: center.clone(), rank });
  }
  options.sort((a, b) => b.rank - a.rank);
  for (const { point } of options.slice(0, 250)) {
    const found = query?.findClosestPoint(point, { halfExtents: { x: 1.5, y: 0.6, z: 1.5 } });
    const p = found?.success ? new T.Vector3().copy(found.point) : point;
    const floor = safeFloor(world, p, terrain);
    if (floor) return floor;
  }
  throw Error(
    'Nenhum piso tem espaço livre para o personagem. Confira a unidade selecionada e a presença de uma laje horizontal.',
  );
}
export function route(query: NavMeshQuery | undefined, start: T.Vector3, end: T.Vector3) {
  if (!query) return [];
  const res = query.computePath(start, end, {
    halfExtents: { x: 0.9, y: 0.85, z: 0.9 },
    maxPathPolys: 512,
    maxStraightPathPoints: 256,
  });
  if (!res.success || !res.path.length) return [];
  const points = res.path.map((p) => new T.Vector3().copy(p));
  // Detour pode retornar um trajeto parcial até a borda de uma ilha.
  if (points.at(-1)!.distanceTo(end) > 1.0) return [];
  return points;
}
function generatedLayout(
  spawn: T.Vector3,
  query: NavMeshQuery | undefined,
  world: R.World,
  terrain: R.Collider,
  box: T.Box3,
): Layout {
  const out: Layout = { spawn, yaw: 0, relays: [], patrols: [] };
  if (!query) return out;
  const radius = Math.min(45, Math.max(4, box.getSize(new T.Vector3()).length() * 0.45));
  const pts: T.Vector3[] = [];
  const priorSeed = getRandomSeed();
  // A mesma estrutura e o mesmo ponto de partida precisam gerar a mesma prova.
  setRandomSeed(42);
  try {
    for (let i = 0; i < 65; i++) {
      const hit = query.findRandomPointAroundCircle(spawn, radius);
      if (!hit.success) continue;
      const p = safeFloor(world, new T.Vector3().copy(hit.randomPoint), terrain);
      if (!p || p.distanceTo(spawn) < 1.8 || !route(query, spawn, p).length) continue;
      pts.push(p);
    }
  } finally {
    setRandomSeed(priorSeed);
  }
  // Separação espacial evita empilhar objetivos ou robôs em patamares pequenos.
  pts.sort((a, b) => b.distanceToSquared(spawn) - a.distanceToSquared(spawn));
  for (const p of pts) {
    if (out.relays.every((x) => x.distanceTo(p) > 3.4)) out.relays.push(p);
    if (out.relays.length === 3) break;
  }
  for (const goal of out.relays) {
    const home = pts.find(
      (p) =>
        p.distanceTo(spawn) > 4.5 &&
        p.distanceTo(goal) > 1.4 &&
        p.distanceTo(goal) < 6 &&
        out.patrols.every((patrol) => patrol[0].distanceTo(p) > 4),
    );
    if (!home) continue;
    const end = pts.find(
      (p) => p.distanceTo(home) > 1.8 && p.distanceTo(home) < 6 && route(query, home, p).length,
    );
    if (end) out.patrols.push([home.clone(), end.clone()]);
  }
  if (out.relays.length) {
    const nearest = out.relays.reduce((a, b) =>
      a.distanceToSquared(spawn) < b.distanceToSquared(spawn) ? a : b,
    );
    out.yaw = Math.atan2(nearest.x - spawn.x, spawn.z - nearest.z);
  }
  return out;
}
export function setLevelSpawn(level: Level, point: T.Vector3) {
  if (level.authored) level.layout.spawn.copy(point);
  else
    level.layout = generatedLayout(
      point.clone(),
      level.query,
      level.world,
      level.terrain,
      level.box,
    );
}
function navigation(positions: Float32Array, indices: Uint32Array, dim: T.Vector3):
  { nav?: NavMesh; query?: NavMeshQuery } {
  const cs = Math.max(0.145, dim.x / 800, dim.z / 800),
    ch = Math.max(0.075, dim.y / 6000);
  const mesh = generateSoloNavMesh(positions, indices, {
    cs,
    ch,
    walkableHeight: Math.ceil(1.65 / ch),
    walkableClimb: Math.floor(0.32 / ch),
    walkableRadius: Math.ceil(0.29 / cs),
    walkableSlopeAngle: 48,
    minRegionArea: 3,
    mergeRegionArea: 16,
    maxSimplificationError: 1.15,
  });
  Raw.destroy(mesh.intermediates.buildContext.raw);
  return mesh.success ? { nav: mesh.navMesh, query: new NavMeshQuery(mesh.navMesh) } : {};
}

/** Monta só a partida. O chamador continua dono do modelo visual em caso de erro. */
export function buildLevel(
  scene: ModelScene,
  { previousLayout, preferredSpawn, storeyId, mapPoint, tutorial }:
    { previousLayout?: Layout; preferredSpawn?: T.Vector3; storeyId?: number; mapPoint?: MapPoint; tutorial?: boolean } = {},
): Level {
  const { asset, root: model, placement, box } = scene;
  if (tutorial && !asset.original) throw Error('O tutorial está disponível na Estação Maré.');
  const practice = tutorial ? makeTutorialPier() : undefined;
  const dim = box.getSize(new T.Vector3());
  const signsGroup = new T.Group();
  let world: R.World | undefined, nav: NavMesh | undefined, query: NavMeshQuery | undefined;
  const dispose = () => {
    query?.destroy();
    nav?.destroy();
    world?.free();
    signsGroup.removeFromParent();
    releaseObject(signsGroup);
    if (practice) {
      practice.root.removeFromParent();
      releaseObject(practice.root);
    }
  };
  try {
    let authoredSpawn: T.Vector3 | undefined,
      authoredYaw = 0;
    const relays: T.Vector3[] = [],
      patrols = new Map<number, { order: number; p: T.Vector3 }[]>();
    const airEnds: T.Vector3[] = [];
    const signs: { pos: T.Vector3; text: string; size: number }[] = [];
    if (!practice) placement.traverse((obj) => {
      const d = obj.userData,
        p = obj.getWorldPosition(new T.Vector3());
      if (d.vaoLivre === 'spawn') {
        authoredSpawn = p;
        authoredYaw = Number(d.yaw) || 0;
      }
      if (d.vaoLivre === 'airPatrol' && (d.ordem === 0 || d.ordem === 1)) airEnds[d.ordem] = p;
      if (d.vaoLivre === 'relay' && relays.length < 12) relays.push(p);
      if (d.vaoLivre === 'patrol' && Number.isInteger(d.rota) && d.rota >= 0 && d.rota < 16) {
        if (!patrols.has(d.rota)) patrols.set(d.rota, []);
        patrols.get(d.rota)!.push({ order: Number(d.ordem) || 0, p });
      }
      if (d.vaoLivre === 'sign' && typeof d.text === 'string' && signs.length < 24)
        signs.push({
          pos: p,
          text: d.text.slice(0, 40),
          size: T.MathUtils.clamp(Number(d.scale) || 1, 0.15, 5),
        });
    });
    const cuttable: T.Mesh[] = [];
    if (!practice) placement.traverseVisible(node => {
      if (!structuralMesh(node) || node instanceof T.InstancedMesh || Array.isArray(node.material)) return;
      for (let parent: T.Object3D | null = node; parent; parent = parent.parent) {
        if (parent.userData.recortavel === undefined) continue;
        if (parent.userData.recortavel === true) cuttable.push(node);
        break;
      }
    });
    if (practice) {
      model.add(practice.root);
      practice.root.updateWorldMatrix(true, true);
    }
    const { positions, indices } = geometryData(placement, false, false, practice?.root);
    world = new R.World({ x: 0, y: -24, z: 0 });
    world.timestep = FIXED;
    const terrain = world.createCollider(
      R.ColliderDesc.trimesh(positions, indices, R.TriMeshFlags.FIX_INTERNAL_EDGES),
    );
    world.step();
    const storeySpawn = mapPoint ? minimapSpawn(scene, world, terrain, mapPoint, storeyId)
      : storeyId === undefined ? undefined : ifcStoreySpawn(scene, world, terrain, storeyId);
    if (!practice) ({ nav, query } = navigation(positions, indices, dim));
    const start = authoredSpawn && safeFloor(world, authoredSpawn, terrain);
    const manual = preferredSpawn && safeFloor(world, preferredSpawn, terrain);
    const practiceSpawn = practice && safeFloor(world, practice.spawn, terrain);
    if (practice && !practiceSpawn) throw Error('O ponto inicial do treino não está livre.');
    const spawn = practiceSpawn || (storeySpawn ?? previousLayout?.spawn ??
      (manual || start || autoSpawn(world, terrain, positions, indices, box, query)));
    const authored = !!start && relays.length > 0;
    const layout: Layout = practice ? { spawn, yaw: 0, relays: [practice.relay], patrols: [] } : previousLayout ??
      (authored
        ? {
            spawn,
            yaw: authoredYaw,
            airPatrol: airEnds[0] && airEnds[1] ? [airEnds[0], airEnds[1]] : undefined,
            relays,
            patrols: [...patrols.values()].map((list) =>
              list.sort((a, b) => a.order - b.order).map((v) => v.p),
            ),
          }
        : generatedLayout(spawn, query, world, terrain, box));
    for (const s of signs) {
      const panel = sign(s.text, s.size);
      panel.position.copy(model.worldToLocal(s.pos));
      signsGroup.add(panel);
    }
    if (signs.length) model.add(signsGroup);
    function cut(target: CutTarget, size: CutSize) {
      if (!cuttable.includes(target.mesh)) return false;
      const next = makeCut(target, size);
      if (!next) return false;
      const mesh = target.mesh, prior = mesh.geometry;
      mesh.geometry = next;
      try {
        const data = geometryData(placement, false, true);
        const paths = data.indices.length ? navigation(data.positions, data.indices, dim) : {};
        try {
          if (data.indices.length) {
            terrain.setShape(new R.TriMesh(data.positions, data.indices, R.TriMeshFlags.FIX_INTERNAL_EDGES));
          } else terrain.setEnabled(false);
        } catch (err) {
          paths.query?.destroy();
          paths.nav?.destroy();
          throw err;
        }
        query?.destroy();
        nav?.destroy();
        ({ nav, query } = paths);
      } catch (err) {
        mesh.geometry = prior;
        next.dispose();
        throw err;
      }
      let shared = false;
      model.traverse(node => { if (node instanceof T.Mesh && node.geometry === prior) shared = true; });
      if (!shared) prior.dispose();
      scene.hasGameplayCuts = true;
      return true;
    }
    return {
      model,
      inspectionRoot: asset.content,
      ifcFaceOwners: asset.ifcFaceOwners,
      world,
      get nav() { return nav; },
      get query() { return query; },
      cuttable, cut,
      get hasCuts() { return scene.hasGameplayCuts; },
      terrain,
      box,
      layout,
      authored,
      measureDamage: watchStructure(placement, () => geometryData(placement, true)),
      title: scene.title,
      original: asset.original,
      spawnAccepted: !!storeySpawn || !preferredSpawn || !!manual,
      practice,
      dispose,
    };
  } catch (err) {
    dispose();
    throw err;
  }
}
