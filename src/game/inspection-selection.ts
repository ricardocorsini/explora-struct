import * as T from 'three';
import { ifcFaceOwner } from '../import/ifc-data';

type PieceSlice = { mesh: T.Mesh; first?: number; end?: number; instanceId?: number };
type Piece =
  | { format: 'IFC'; expressId: number; slices: PieceSlice[] }
  | { format: 'GLB'; name: string | null; instanceId?: number; slices: PieceSlice[] };

const triangleCount = (mesh: T.Mesh) =>
  Math.floor((mesh.geometry.index?.count ?? mesh.geometry.getAttribute('position')?.count ?? 0) / 3);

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

  constructor(private readonly root: T.Object3D, private readonly ifcOwners?: ReadonlyMap<T.Mesh, Uint32Array>) {
    for (const [mesh, owners] of ifcOwners ?? []) {
      for (let i = 0; i < owners.length; i += 2) {
        const id = owners[i + 1], slices = this.byElement.get(id) ?? [];
        // O último intervalo acompanha o tamanho da malha. Os lotes recortáveis têm um único dono.
        slices.push({ mesh, first: owners[i], end: owners[i + 2] });
        this.byElement.set(id, slices);
      }
    }
  }

  pick(x: number, y: number, camera: T.PerspectiveCamera | T.OrthographicCamera): Piece | null {
    const meshes: T.Mesh[] = [];
    this.root.updateWorldMatrix(true, true);
    this.root.traverseVisible((obj) => {
      if (obj instanceof T.Mesh && triangleCount(obj)) meshes.push(obj);
    });
    camera.updateMatrixWorld();
    this.ray.layers.mask = camera.layers.mask;
    this.ray.setFromCamera(this.ndc.set(x, y), camera);
    for (const hit of this.ray.intersectObjects(meshes, false)) {
      const mesh = hit.object as T.Mesh;
      const material = Array.isArray(mesh.material) ? mesh.material[hit.face?.materialIndex ?? 0] : mesh.material;
      const depth = -this.pointInView.copy(hit.point).applyMatrix4(camera.matrixWorldInverse).z;
      if (!material?.visible || (material.transparent && material.opacity === 0) ||
          depth < camera.near || depth > camera.far) continue;
      if (this.ifcOwners) {
        const owners = this.ifcOwners.get(mesh);
        const id = owners && hit.faceIndex != null
          ? ifcFaceOwner(owners, hit.faceIndex, triangleCount(mesh))
          : undefined;
        const slices = id !== undefined ? this.byElement.get(id) : undefined;
        if (id !== undefined && slices) return { format: 'IFC', expressId: id, slices };
      } else {
        return {
          format: 'GLB', name: nameOf(mesh), instanceId: hit.instanceId,
          slices: [{ mesh, instanceId: hit.instanceId }],
        };
      }
    }
    return null;
  }

  show(piece: Piece) {
    this.clear();
    const box = new T.Box3(), local = new T.Box3(), instance = new T.Matrix4();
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
      }
      overlay.renderOrder = 100;
      this.highlight.add(overlay);
      if (!geo.boundingBox) geo.computeBoundingBox();
      if (geo.boundingBox) box.union(local.copy(geo.boundingBox).applyMatrix4(overlay.matrix));
    }
    return box;
  }

  clear() {
    this.highlight.clear();
    for (const geo of this.ownedGeometry) geo.dispose();
    this.ownedGeometry.clear();
  }

  dispose() {
    this.clear();
    this.highlight.removeFromParent();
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
