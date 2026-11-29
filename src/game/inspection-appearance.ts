import * as T from 'three';
import type { IfcSpatialIndex } from '../import/ifc-data';
import { ifcStyleColor, inspectionOpacity, type InspectionStyle } from './inspection-styles';

type Materials = T.Mesh['material'];
type VertexColor = ReturnType<T.BufferGeometry['getAttribute']>;
type MaterialSwap = { mesh: T.Mesh; original: Materials; styled: Materials; colors?: VertexColor };
const classAttribute = 'inspectionIfcColor';
const visibleMaterial = (material?: T.Material) => material?.visible && !(material.transparent && material.opacity === 0);

function visibleEdges(mesh: T.Mesh) {
  const { geometry, material } = mesh;
  const position = geometry.getAttribute('position');
  if (!position) return null;
  const index = geometry.index, total = index?.count ?? position.count;
  const begin = Math.max(0, geometry.drawRange.start);
  const end = Math.min(total, begin + geometry.drawRange.count);
  const groups = Array.isArray(material)
    ? geometry.groups.filter((group) => visibleMaterial(material[group.materialIndex ?? 0]))
    : visibleMaterial(material) ? [{ start: 0, count: total }] : [];
  const ranges = groups.map((group) => {
    const first = Math.max(begin, group.start);
    return { first, count: Math.max(0, Math.min(end, group.start + group.count) - first) };
  }).filter((range) => range.count > 0);
  if (!ranges.length) return null;
  const input = new T.BufferGeometry().setAttribute('position', position);
  if (!(mesh instanceof T.InstancedMesh) &&
      (mesh instanceof T.SkinnedMesh || mesh.morphTargetInfluences?.some((weight) => weight !== 0))) {
    const vertices = new Float32Array(position.count * 3), point = new T.Vector3();
    for (let i = 0; i < position.count; i++) mesh.getVertexPosition(i, point).toArray(vertices, i * 3);
    input.setAttribute('position', new T.BufferAttribute(vertices, 3));
  }
  if (ranges.length === 1 && ranges[0].first === 0 && ranges[0].count === total) {
    if (index) input.setIndex(index);
  } else {
    const indices = new Uint32Array(ranges.reduce((sum, range) => sum + range.count, 0));
    let slot = 0;
    for (const { first, count } of ranges)
      for (let i = first; i < first + count; i++) indices[slot++] = index ? index.getX(i) : i;
    input.setIndex(new T.BufferAttribute(indices, 1));
  }
  // Desenha contornos e quinas, não as diagonais da tesselação.
  return new T.EdgesGeometry(input, 20);
}

function outlineMaterial(instanced: boolean) {
  const material = new T.LineBasicMaterial({
    color: '#142629', transparent: true, opacity: 0.87, depthWrite: false, toneMapped: false,
  });
  material.onBeforeCompile = (shader) => {
    let code = shader.vertexShader;
    if (instanced) {
      code = 'attribute mat4 edgeInstance;\n' + code.replace('#include <begin_vertex>',
        '#include <begin_vertex>\ntransformed = (edgeInstance * vec4(transformed, 1.0)).xyz;');
    }
    shader.vertexShader = code.replace('#include <project_vertex>',
      '#include <project_vertex>\ngl_Position.z -= 0.00002 * gl_Position.w;');
  };
  material.customProgramCacheKey = () => instanced ? 'inspection-outline-instanced' : 'inspection-outline';
  return material;
}

export class InspectionAppearance {
  readonly lines = new T.Group();
  private mode: InspectionStyle = 'original';
  private opacity: number = inspectionOpacity.initial;
  private swapCache?: MaterialSwap[];
  private edgeDirty = true;
  private edgeMaterial?: T.LineBasicMaterial;
  private instancedEdgeMaterial?: T.LineBasicMaterial;
  private readonly glass = new Map<T.Material, T.Material>();
  private readonly tinted = new Map<T.Material, T.Material>();
  private classes?: ReadonlyMap<number, string | null>;

  constructor(
    private readonly meshes: () => T.Mesh[],
    private readonly owners?: ReadonlyMap<T.Mesh, Uint32Array>,
    private readonly spatial?: IfcSpatialIndex,
  ) {
    this.lines.name = 'Arestas de inspeção';
    this.lines.visible = false;
  }

  setStyle(mode: InspectionStyle) {
    if (mode === 'ifc' && !this.owners) return false;
    if (this.mode !== mode) {
      this.mode = mode;
      this.swapCache = undefined;
      this.lines.visible = mode === 'edges';
    }
    return true;
  }

  setOpacity(percent: number) {
    if (Number.isFinite(percent)) {
      this.opacity = Math.round(T.MathUtils.clamp(percent, inspectionOpacity.min, inspectionOpacity.max));
      for (const [original, clone] of this.glass) this.adjustGlass(original, clone);
    }
    return this.opacity;
  }

  invalidate() {
    this.swapCache = undefined;
    this.edgeDirty = true;
  }

  /** Trocas restritas ao desenho. O raycast, o recorte do jogo e a física usam os originais. */
  render<T>(draw: () => T): T {
    if (this.mode === 'edges' && this.edgeDirty) this.buildEdges();
    if (this.mode === 'original' || this.mode === 'edges' ||
        (this.mode === 'transparent' && this.opacity === inspectionOpacity.max)) return draw();
    const swaps = this.swapCache ??= this.buildSwaps();
    const previous = new Map<T.BufferGeometry, VertexColor | undefined>();
    for (const { mesh, styled, colors } of swaps) {
      mesh.material = styled;
      if (!colors) continue;
      if (!previous.has(mesh.geometry)) previous.set(mesh.geometry, mesh.geometry.getAttribute('color'));
      mesh.geometry.setAttribute('color', colors);
    }
    try {
      return draw();
    } finally {
      for (const { mesh, original } of swaps) mesh.material = original;
      for (const [geometry, attribute] of previous) {
        if (attribute) geometry.setAttribute('color', attribute);
        else geometry.deleteAttribute('color');
      }
    }
  }

  dispose() {
    this.clearEdges();
    this.lines.removeFromParent();
    this.edgeMaterial?.dispose();
    this.instancedEdgeMaterial?.dispose();
    for (const variants of [this.glass, this.tinted]) {
      for (const variant of variants.values()) variant.dispose();
      variants.clear();
    }
    this.swapCache = undefined;
  }

  private buildSwaps() {
    const swaps: MaterialSwap[] = [];
    const ifc = this.mode === 'ifc';
    for (const mesh of this.meshes()) {
      const colors = ifc ? this.classColors(mesh) : undefined;
      if (ifc && !colors) continue;
      const original = mesh.material;
      const variant = (material: T.Material) => this.variant(material, ifc);
      const styled = Array.isArray(original) ? original.map(variant) : variant(original);
      swaps.push({ mesh, original, styled, colors });
    }
    return swaps;
  }

  private variant(original: T.Material, ifc: boolean) {
    const cache = ifc ? this.tinted : this.glass;
    const existing = cache.get(original);
    if (existing) return existing;
    const clone = original.clone();
    clone.onBeforeCompile = original.onBeforeCompile;
    clone.customProgramCacheKey = original.customProgramCacheKey;
    if (ifc) {
      clone.vertexColors = true;
      if ('color' in clone && clone.color instanceof T.Color) clone.color.set(0xffffff);
    } else this.adjustGlass(original, clone);
    cache.set(original, clone);
    return clone;
  }

  private adjustGlass(original: T.Material, clone: T.Material) {
    const factor = this.opacity / 100;
    clone.opacity = original.opacity * factor;
    clone.alphaTest = original.alphaTest * factor;
    clone.transparent = true;
    clone.depthWrite = false;
  }

  private classColors(mesh: T.Mesh) {
    const owners = this.owners?.get(mesh);
    if (!owners) return undefined;
    const { geometry } = mesh;
    const cached = geometry.getAttribute(classAttribute);
    if (cached) return cached;
    const position = geometry.getAttribute('position'), index = geometry.index;
    const count = index?.count ?? position.count;
    const rgb = new Uint8Array(position.count * 3), color = new T.Color();
    this.classes ??= new Map(this.spatial?.elements.map(({ expressId, ifcClass }) => [expressId, ifcClass]));
    // O importador IFC mantém os vértices de cada elemento separados, mesmo dentro de um lote.
    for (let i = 0; i < owners.length; i += 2) {
      color.set(ifcStyleColor(this.classes.get(owners[i + 1]) ?? null));
      const r = Math.round(color.r * 255), g = Math.round(color.g * 255), b = Math.round(color.b * 255);
      const end = Math.min(count, (owners[i + 2] ?? count / 3) * 3);
      for (let j = owners[i] * 3; j < end; j++) {
        const slot = (index ? index.getX(j) : j) * 3;
        rgb[slot] = r; rgb[slot + 1] = g; rgb[slot + 2] = b;
      }
    }
    // Alias na malha importada para reuso entre inspeções e descarte junto da geometria original.
    const attribute = new T.BufferAttribute(rgb, 3, true);
    geometry.setAttribute(classAttribute, attribute);
    return attribute;
  }

  private buildEdges() {
    this.clearEdges();
    for (const mesh of this.meshes()) {
      const edges = visibleEdges(mesh);
      if (!edges?.getAttribute('position').count) continue;
      let geometry: T.BufferGeometry = edges;
      let material: T.LineBasicMaterial;
      if (mesh instanceof T.InstancedMesh) {
        // Desenho único para as instâncias que a camada de visibilidade manteve.
        const instances = new T.InstancedBufferGeometry();
        instances.instanceCount = mesh.count;
        instances.setAttribute('position', edges.getAttribute('position'));
        instances.setAttribute('edgeInstance', mesh.instanceMatrix.clone());
        geometry = instances;
        material = this.instancedEdgeMaterial ??= outlineMaterial(true);
      } else material = this.edgeMaterial ??= outlineMaterial(false);
      const line = new T.LineSegments(geometry, material);
      line.matrixAutoUpdate = false;
      line.matrix.copy(mesh.matrixWorld);
      line.layers.mask = mesh.layers.mask;
      line.frustumCulled = !(geometry instanceof T.InstancedBufferGeometry);
      line.renderOrder = 2;
      this.lines.add(line);
    }
    this.edgeDirty = false;
  }

  private clearEdges() {
    for (const child of this.lines.children) (child as T.LineSegments).geometry.dispose();
    this.lines.clear();
  }
}
