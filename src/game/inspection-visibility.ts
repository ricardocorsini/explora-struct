import * as T from 'three';

export type InspectionKey =
  | { format: 'IFC'; expressId: number }
  | { format: 'GLB'; mesh: T.Mesh; instanceId?: number };
export type InspectionVisibilityState = 'all' | 'hidden' | 'isolated';
export type StoredInspectionKey =
  | { format: 'IFC'; expressId: number }
  | { format: 'GLB'; meshIndex: number; instanceId?: number };
export interface InspectionVisibilitySnapshot {
  hidden: StoredInspectionKey[];
  isolated: StoredInspectionKey | null;
}
type DrawGroup = T.BufferGeometry['groups'][number];

export const triangleCount = (mesh: T.Mesh) =>
  Math.floor((mesh.geometry.index?.count ?? mesh.geometry.getAttribute('position')?.count ?? 0) / 3);

function visibleIfcGroups(owners: Uint32Array, triangles: number, allowed: (id: number) => boolean) {
  const groups: DrawGroup[] = [];
  for (let i = 0; i < owners.length; i += 2) {
    if (!allowed(owners[i + 1])) continue;
    const start = owners[i] * 3, end = Math.min(triangles, owners[i + 2] ?? triangles) * 3;
    if (end <= start) continue;
    const previous = groups.at(-1);
    if (previous && previous.start + previous.count === start) previous.count += end - start;
    else groups.push({ start, count: end - start, materialIndex: 0 });
  }
  return groups;
}

function intersectGroups(visible: DrawGroup[], original: DrawGroup[]) {
  return original.flatMap((group) => {
    const end = group.start + group.count;
    return visible.flatMap((range) => {
      const start = Math.max(group.start, range.start);
      const count = Math.min(end, range.start + range.count) - start;
      return count > 0 ? [{ start, count, materialIndex: group.materialIndex }] : [];
    });
  });
}

/** Máscara temporária da inspeção. Não muda a geometria de colisão nem o arquivo de origem. */
export class InspectionVisibility {
  readonly objects = new T.Group();
  private readonly hiddenIfc = new Set<number>();
  private readonly hiddenGlb = new Map<T.Mesh, Set<number | undefined>>();
  private isolated?: InspectionKey;
  private ifcFilter?: ReadonlySet<number>;
  private readonly undo: (() => void)[] = [];
  private readonly proxies = new Map<T.Mesh, { mesh: T.InstancedMesh; ids: number[] }>();
  private meshOrder?: T.Mesh[];

  constructor(
    private readonly root: T.Object3D,
    private readonly ifcOwners?: ReadonlyMap<T.Mesh, Uint32Array>,
    private readonly extras: readonly T.Object3D[] = [],
  ) {}

  get state(): InspectionVisibilityState {
    if (this.isolated) return 'isolated';
    return this.hiddenIfc.size || this.hiddenGlb.size ? 'hidden' : 'all';
  }

  hide(key: InspectionKey) {
    if (key.format === 'IFC') this.hiddenIfc.add(key.expressId);
    else {
      const hidden = this.hiddenGlb.get(key.mesh) ?? new Set<number | undefined>();
      hidden.add(key.instanceId);
      this.hiddenGlb.set(key.mesh, hidden);
    }
    this.apply();
  }

  isolate(key: InspectionKey) {
    this.isolated = key;
    this.apply();
  }

  allows(key: InspectionKey) {
    return key.format === 'IFC' ? this.allowsIfc(key.expressId) : this.allowsGlb(key.mesh, key.instanceId);
  }

  filterIfc(ids?: ReadonlySet<number>) {
    this.ifcFilter = ids;
    this.apply();
  }

  snapshot(): InspectionVisibilitySnapshot {
    const hidden: StoredInspectionKey[] = [];
    if (this.ifcOwners) {
      for (const expressId of this.hiddenIfc) hidden.push({ format: 'IFC', expressId });
      return { hidden, isolated: this.isolated?.format === 'IFC' ? { ...this.isolated } : null };
    }
    if (!this.hiddenGlb.size && !this.isolated) return { hidden, isolated: null };
    const meshIndex = new Map(this.orderedMeshes().map((mesh, index) => [mesh, index]));
    for (const [mesh, ids] of this.hiddenGlb) {
      const index = meshIndex.get(mesh);
      if (index === undefined) continue;
      for (const instanceId of ids) hidden.push({ format: 'GLB', meshIndex: index, instanceId });
    }
    const key = this.isolated;
    const index = key?.format === 'GLB' ? meshIndex.get(key.mesh) : undefined;
    return { hidden, isolated: key?.format === 'GLB' && index !== undefined
      ? { format: 'GLB', meshIndex: index, instanceId: key.instanceId } : null };
  }

  restoreSnapshot(state: InspectionVisibilitySnapshot, ids?: ReadonlySet<number>) {
    this.hiddenIfc.clear();
    this.hiddenGlb.clear();
    this.ifcFilter = ids;
    const validIfc = new Set<number>();
    if (state.hidden.length || state.isolated) {
      for (const owners of this.ifcOwners?.values() ?? [])
        for (let i = 1; i < owners.length; i += 2) validIfc.add(owners[i]);
    }
    const decode = (key: StoredInspectionKey): InspectionKey | undefined => {
      if (key.format === 'IFC') return validIfc.has(key.expressId) ? key : undefined;
      if (this.ifcOwners) return undefined;
      const mesh = this.orderedMeshes()[key.meshIndex];
      if (!mesh) return undefined;
      const { instanceId } = key;
      if (mesh instanceof T.InstancedMesh ? instanceId === undefined || instanceId < 0 || instanceId >= mesh.count
        : instanceId !== undefined) return undefined;
      return { format: 'GLB', mesh, instanceId };
    };
    for (const stored of state.hidden) {
      const key = decode(stored);
      if (key?.format === 'IFC') this.hiddenIfc.add(key.expressId);
      else if (key) {
        const hidden = this.hiddenGlb.get(key.mesh) ?? new Set<number | undefined>();
        hidden.add(key.instanceId);
        this.hiddenGlb.set(key.mesh, hidden);
      }
    }
    this.isolated = state.isolated ? decode(state.isolated) : undefined;
    this.apply();
  }

  private orderedMeshes() {
    if (this.meshOrder) return this.meshOrder;
    const meshes: T.Mesh[] = [];
    // Usa a hierarquia importada do mesmo arquivo, não UUIDs, nomes ou cópias da inspeção.
    this.root.traverse((object) => { if (object instanceof T.Mesh) meshes.push(object); });
    return this.meshOrder = meshes;
  }

  restore() {
    this.hiddenIfc.clear();
    this.hiddenGlb.clear();
    this.isolated = undefined;
    this.apply();
  }

  dispose() {
    this.ifcFilter = undefined;
    this.restore();
  }

  withUnfilteredModel<T>(work: () => T): T {
    if (this.state === 'all' && !this.ifcFilter) return work();
    this.resetRendering();
    try {
      return work();
    } finally {
      this.apply();
    }
  }

  pickProxies() {
    return this.proxies.keys();
  }

  sourceOf(mesh: T.Mesh, instanceId?: number) {
    const view = this.proxies.get(mesh);
    if (view && instanceId !== undefined) return { mesh: view.mesh, instanceId: view.ids[instanceId] };
    return { mesh, instanceId };
  }

  private allowsIfc(id: number) {
    const only = this.isolated;
    return (!this.ifcFilter || this.ifcFilter.has(id)) && !this.hiddenIfc.has(id) &&
      (!only || (only.format === 'IFC' && only.expressId === id));
  }

  private allowsGlb(mesh: T.Mesh, instanceId?: number) {
    const only = this.isolated;
    return !this.hiddenGlb.get(mesh)?.has(instanceId) &&
      (!only || (only.format === 'GLB' && only.mesh === mesh && only.instanceId === instanceId));
  }

  private resetRendering() {
    while (this.undo.length) this.undo.pop()!();
    this.proxies.clear();
  }

  private hideLayers(object: T.Object3D) {
    const mask = object.layers.mask;
    if (!mask) return;
    object.layers.mask = 0; // Não esconde filhos que são peças independentes.
    this.undo.push(() => { object.layers.mask = mask; });
  }

  private apply() {
    this.resetRendering();
    if (this.state === 'all' && !this.ifcFilter) return;
    this.root.updateWorldMatrix(true, true);
    this.root.traverseVisible((object) => {
      if (object instanceof T.Mesh) {
        if (this.ifcOwners) this.filterIfcBatch(object);
        else this.filterGlbMesh(object);
      } else if (this.isolated &&
          (object instanceof T.Line || object instanceof T.Points || object instanceof T.Sprite))
        this.hideLayers(object);
    });
    if (this.isolated) for (const extra of this.extras) {
      if (!extra.visible) continue;
      extra.visible = false;
      this.undo.push(() => { extra.visible = true; });
    }
  }

  private filterIfcBatch(mesh: T.Mesh) {
    const owners = this.ifcOwners!.get(mesh);
    if (!owners) {
      if (this.isolated || this.ifcFilter) this.hideLayers(mesh);
      return;
    }
    const triangles = triangleCount(mesh);
    const visible = visibleIfcGroups(owners, triangles, (id) => this.allowsIfc(id));
    if (!visible.length) {
      this.hideLayers(mesh);
      return;
    }
    if (visible.length === 1 && visible[0].start === 0 && visible[0].count === triangles * 3) return;
    const geometry = mesh.geometry, groups = geometry.groups, material = mesh.material;
    // Render e raycast usam os mesmos grupos. O índice original não muda, então faceIndex
    // continua apontando para o expressID original, inclusive em lotes mistos.
    geometry.groups = Array.isArray(material) ? intersectGroups(visible, groups) : visible;
    if (!Array.isArray(material)) mesh.material = [material];
    this.undo.push(() => {
      geometry.groups = groups;
      mesh.material = material;
    });
  }

  private filterGlbMesh(mesh: T.Mesh) {
    if (!(mesh instanceof T.InstancedMesh)) {
      if (!this.allowsGlb(mesh)) this.hideLayers(mesh);
      return;
    }
    if (!this.isolated && !this.hiddenGlb.has(mesh)) return;
    const ids: number[] = [];
    for (let id = 0; id < mesh.count; id++) if (this.allowsGlb(mesh, id)) ids.push(id);
    if (ids.length === mesh.count) return;
    if (ids.length) this.showInstances(mesh, ids);
    this.hideLayers(mesh);
  }

  private showInstances(mesh: T.InstancedMesh, ids: number[]) {
    // A cópia contém só as instâncias visíveis. Matrizes, índices e cores do GLB ficam intactos.
    const view = new T.InstancedMesh(mesh.geometry, mesh.material, ids.length);
    view.matrixAutoUpdate = false;
    view.matrix.copy(mesh.matrixWorld);
    view.layers.mask = mesh.layers.mask;
    view.castShadow = mesh.castShadow;
    view.receiveShadow = mesh.receiveShadow;
    view.renderOrder = mesh.renderOrder;
    view.frustumCulled = mesh.frustumCulled;
    const matrix = new T.Matrix4(), color = new T.Color();
    const morph = mesh.morphTexture ? new T.Mesh(mesh.geometry, mesh.material) : undefined;
    ids.forEach((id, slot) => {
      mesh.getMatrixAt(id, matrix);
      view.setMatrixAt(slot, matrix);
      if (mesh.instanceColor) {
        mesh.getColorAt(id, color);
        view.setColorAt(slot, color);
      }
      if (morph?.morphTargetInfluences) {
        mesh.getMorphAt(id, morph);
        view.setMorphAt(slot, morph);
      }
    });
    this.proxies.set(view, { mesh, ids });
    this.objects.add(view);
    view.updateWorldMatrix(true, false);
    this.undo.push(() => {
      view.removeFromParent();
      view.dispose();
    });
  }
}
