import * as T from 'three';

export const visibleMaterial = (material?: T.Material) =>
  material?.visible && !(material.transparent && material.opacity === 0);

/** Arestas reais dos triângulos atualmente desenhados, sem as diagonais coplanares. */
export function visibleEdges(mesh: T.Mesh) {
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
  return new T.EdgesGeometry(input, 20);
}
