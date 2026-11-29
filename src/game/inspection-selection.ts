import * as T from 'three';
import { ifcFaceOwner, type IfcSpatialIndex } from '../import/ifc-data';
import { InspectionAppearance } from './inspection-appearance';
import { visibleMaterial } from './inspection-edges';
import { InspectionSnap, type InspectionProjection, type SnapPointer } from './inspection-snap';
import type { InspectionStyle } from './inspection-styles';
import { InspectionVisibility, triangleCount, type InspectionKey, type InspectionVisibilitySnapshot } from './inspection-visibility';

type PieceSlice = { mesh: T.Mesh; first?: number; end?: number; instanceId?: number };
export type InspectionPiece = { slices: PieceSlice[] } & (
  | Extract<InspectionKey, { format: 'IFC' }>
  | (Extract<InspectionKey, { format: 'GLB' }> & { name: string | null })
);

function nameOf(mesh: T.Mesh) {
  const own = mesh.userData.name;
  if (typeof own === 'string' && own.trim()) return own.trim();
  if (mesh.name.trim() && !/^mesh_\d+(?:_\d+)*$/.test(mesh.name)) return mesh.name.trim();
  const parent = mesh.parent?.userData.name;
  return typeof parent === 'string' && parent.trim() ? parent.trim() : null;
}

function geometrySlice(mesh: T.Mesh, first: number, end: number) {
  const points = new Float32Array((end - first) * 9);
  const index = mesh.geometry.index, v = new T.Vector3();
  for (let i = first * 3, j = 0; i < end * 3; i++, j += 3) {
    mesh.getVertexPosition(index ? index.getX(i) : i, v).toArray(points, j);
  }
  return new T.BufferGeometry().setAttribute('position', new T.BufferAttribute(points, 3));
}

export class InspectionSelection {
  readonly highlight = new T.Group();
  readonly objects = new T.Group();
  private readonly filters: InspectionVisibility;
  private readonly appearance: InspectionAppearance;
  private readonly snapper = new InspectionSnap();
  private highlighted?: InspectionPiece;
  private readonly ray = new T.Raycaster();
  private readonly ndc = new T.Vector2();
  private readonly pointInView = new T.Vector3();
  private readonly byElement = new Map<number, PieceSlice[]>();
  private readonly ownedGeometry = new Set<T.BufferGeometry>();
  private readonly material = new T.MeshBasicMaterial({
    color: 0xffae42,
    transparent: true,
    opacity: 0.64,
    depthWrite: false,
    side: T.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -2,
    toneMapped: false,
  });

  constructor(
    private readonly root: T.Object3D,
    private readonly ifcOwners?: ReadonlyMap<T.Mesh, Uint32Array>,
    extras?: readonly T.Object3D[],
    ifcSpatial?: IfcSpatialIndex,
  ) {
    this.filters = new InspectionVisibility(root, ifcOwners, extras);
    this.appearance = new InspectionAppearance(() => this.meshes(), ifcOwners, ifcSpatial);
    this.objects.add(this.highlight, this.filters.objects, this.appearance.lines);
    for (const [mesh, owners] of ifcOwners ?? []) {
      for (let i = 0; i < owners.length; i += 2) {
        const id = owners[i + 1], slices = this.byElement.get(id) ?? [];
        // O último intervalo acompanha o tamanho da malha. Os lotes recortáveis têm um único dono.
        slices.push({ mesh, first: owners[i], end: owners[i + 2] });
        this.byElement.set(id, slices);
      }
    }
  }

  get visibility() { return this.filters.state; }
  visibilitySnapshot() { return this.filters.snapshot(); }
  restoreVisibilitySnapshot(state: InspectionVisibilitySnapshot, ids?: ReadonlySet<number>) {
    this.clear();
    this.filters.restoreSnapshot(state, ids);
    this.maskChanged();
  }

  ifcPiece(expressId: number): InspectionPiece | null {
    const slices = this.byElement.get(expressId);
    return slices ? { format: 'IFC', expressId, slices } : null;
  }

  allows(piece: InspectionPiece) { return this.filters.allows(piece); }

  setStyle(mode: InspectionStyle) { return this.appearance.setStyle(mode); }
  setOpacity(percent: number) { return this.appearance.setOpacity(percent); }
  withAppearance<T>(draw: () => T): T { return this.appearance.render(draw); }

  private maskChanged() {
    this.appearance.invalidate();
    this.snapper.invalidate();
  }

  filterIfc(ids?: ReadonlySet<number>) {
    this.filters.filterIfc(ids);
    this.maskChanged();
  }

  hide(piece: InspectionPiece) {
    this.filters.hide(piece);
    this.maskChanged();
    if (this.highlighted && !this.filters.allows(this.highlighted)) this.clear();
  }

  isolate(piece: InspectionPiece) {
    this.filters.isolate(piece);
    this.maskChanged();
    if (this.highlighted && !this.filters.allows(this.highlighted)) this.clear();
  }

  restoreVisibility() {
    this.filters.restore();
    this.maskChanged();
  }
  withUnfilteredModel<T>(work: () => T): T {
    try {
      return this.filters.withUnfilteredModel(work);
    } finally {
      this.maskChanged();
    }
  }

  private meshes() {
    const meshes = [...this.filters.pickProxies()];
    this.root.updateWorldMatrix(true, true);
    this.root.traverseVisible((obj) => {
      if (obj instanceof T.Mesh && obj.layers.mask && triangleCount(obj)) meshes.push(obj);
    });
    return meshes;
  }

  pick(x: number, y: number, camera: InspectionProjection, cut?: T.Plane | null): InspectionPiece | null {
    return this.pickSurface(x, y, camera, cut)?.piece ?? null;
  }

  pickSurface(x: number, y: number, camera: InspectionProjection, cut?: T.Plane | null) {
    const meshes = this.meshes();
    camera.updateMatrixWorld();
    return this.firstSurface(x, y, camera, meshes, cut);
  }

  snap(pointer: SnapPointer, camera: InspectionProjection, cut?: T.Plane | null) {
    const meshes = this.meshes();
    camera.updateMatrixWorld();
    return this.snapper.pick(pointer, camera, meshes,
      (x, y) => this.firstSurface(x, y, camera, meshes, cut)?.hit ?? null, cut);
  }

  private firstSurface(x: number, y: number, camera: InspectionProjection, meshes: T.Mesh[], cut?: T.Plane | null) {
    this.ray.layers.mask = camera.layers.mask;
    this.ray.setFromCamera(this.ndc.set(x, y), camera);
    for (const hit of this.ray.intersectObjects<T.Mesh>(meshes, false)) {
      if (cut && cut.distanceToPoint(hit.point) < 0) continue;
      const mesh = hit.object;
      const material = Array.isArray(mesh.material) ? mesh.material[hit.face?.materialIndex ?? 0] : mesh.material;
      const depth = -this.pointInView.copy(hit.point).applyMatrix4(camera.matrixWorldInverse).z;
      if (!visibleMaterial(material) || depth < camera.near || depth > camera.far) continue;
      if (this.ifcOwners) {
        const owners = this.ifcOwners.get(mesh);
        const id = owners && hit.faceIndex != null
          ? ifcFaceOwner(owners, hit.faceIndex, triangleCount(mesh))
          : undefined;
        const piece = id !== undefined ? this.ifcPiece(id) : null;
        if (piece && this.filters.allows(piece)) return { hit, piece };
      } else {
        const source = this.filters.sourceOf(mesh, hit.instanceId);
        const piece: InspectionPiece = {
          format: 'GLB', ...source, name: nameOf(source.mesh), slices: [source],
        };
        if (this.filters.allows(piece)) return { hit, piece };
      }
    }
    return null;
  }

  show(piece: InspectionPiece) {
    this.clear();
    const box = new T.Box3(), local = new T.Box3(), instance = new T.Matrix4();
    if (!this.filters.allows(piece)) return box;
    this.root.updateWorldMatrix(true, true);
    for (const { mesh, first = 0, end, instanceId } of piece.slices) {
      if (!this.visible(mesh)) continue;
      const total = triangleCount(mesh), last = Math.min(total, end ?? total);
      if (last <= first) continue;
      const entire = first === 0 && last === total;
      const geo = entire ? mesh.geometry : geometrySlice(mesh, first, last);
      if (!entire) this.ownedGeometry.add(geo);
      const overlay = new T.Mesh(geo, this.material);
      if (entire && mesh.morphTargetInfluences)
        overlay.morphTargetInfluences = [...mesh.morphTargetInfluences];
      overlay.matrixAutoUpdate = false;
      overlay.matrix.copy(mesh.matrixWorld);
      if (instanceId !== undefined && mesh instanceof T.InstancedMesh) {
        mesh.getMatrixAt(instanceId, instance);
        overlay.matrix.multiply(instance);
        if (mesh.morphTexture && overlay.morphTargetInfluences) mesh.getMorphAt(instanceId, overlay);
      }
      overlay.renderOrder = 100;
      this.highlight.add(overlay);
      if (!geo.boundingBox) geo.computeBoundingBox();
      if (geo.boundingBox) box.union(local.copy(geo.boundingBox).applyMatrix4(overlay.matrix));
    }
    if (!box.isEmpty()) this.highlighted = piece;
    return box;
  }

  clear() {
    this.highlighted = undefined;
    this.highlight.clear();
    for (const geo of this.ownedGeometry) geo.dispose();
    this.ownedGeometry.clear();
  }

  dispose() {
    this.clear();
    this.appearance.dispose();
    this.filters.dispose();
    this.snapper.invalidate();
    this.objects.removeFromParent();
    this.material.dispose();
  }

  private visible(mesh: T.Mesh) {
    for (let node: T.Object3D | null = mesh; node; node = node.parent) {
      if (!node.visible) return false;
      if (node === this.root) return true;
    }
    return false;
  }
}
