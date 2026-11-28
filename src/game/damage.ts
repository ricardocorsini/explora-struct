// Volume de jogo em uma grade fixa, no sistema de coordenadas da fase (metros).
// O mesmo voxel pertence ao material uma única vez, inclusive nas interseções de peças.
import { Box3, InstancedMesh, Mesh, Object3D, Triangle, Vector3 } from 'three';

export interface MaterialMesh {
  positions: Float32Array;
  indices: Uint32Array;
}

interface Grid {
  origin: number[];
  step: number;
  size: number[];
}

function gridFor(mesh: MaterialMesh): Grid {
  const bounds = new Box3(),
    v = new Vector3();
  for (const i of mesh.indices) bounds.expandByPoint(v.fromArray(mesh.positions, i * 3));
  if (bounds.isEmpty()) return { origin: [0, 0, 0], step: 0.1, size: [1, 1, 1] };
  const extent = bounds.getSize(v).toArray();
  const longest = Math.max(...extent);
  // Limita o custo de projeção em malhas densas com triângulos longos ou sobrepostos.
  let projectedArea = 0;
  const a = new Vector3(),
    b = new Vector3(),
    c = new Vector3();
  for (let t = 0; t < mesh.indices.length; t += 3) {
    a.fromArray(mesh.positions, 3 * mesh.indices[t]);
    b.fromArray(mesh.positions, 3 * mesh.indices[t + 1]);
    c.fromArray(mesh.positions, 3 * mesh.indices[t + 2]);
    const dx = Math.max(a.x, b.x, c.x) - Math.min(a.x, b.x, c.x);
    const dy = Math.max(a.y, b.y, c.y) - Math.min(a.y, b.y, c.y);
    const dz = Math.max(a.z, b.z, c.z) - Math.min(a.z, b.z, c.z);
    projectedArea += dx * dy + dy * dz + dz * dx;
  }
  const step = Math.max(
    1e-6,
    Math.min(0.1, longest / 32),
    longest / 96,
    Math.sqrt(projectedArea / 350_000),
  );
  // Margem nos dois lados para representar também superfícies sem espessura.
  return {
    origin: bounds.min.toArray().map((n) => n - step / 2),
    step,
    size: extent.map((n) => Math.ceil(n / step) + 2),
  };
}

// Em cada eixo, o número orientado de travessias até o centro da célula é
// calculado nas duas direções. Uma face aberta isolada não preenche o espaço atrás dela.
function rasterize(mesh: MaterialMesh, grid: Grid) {
  const n = grid.size,
    stride = [1, n[0], n[0] * n[1]],
    count = stride[2] * n[2];
  const surface = new Uint8Array(count),
    insideAxes = new Uint8Array(count);
  const tri = new Triangle(),
    verts = [tri.a, tri.b, tri.c],
    normal = new Vector3();
  const box = new Box3(),
    coord = [0, 0, 0];
  const delta = new Int32Array(count);
  for (let axis = 0; axis < 3; axis++) {
    delta.fill(0);
    const u = (axis + 1) % 3,
      v = (axis + 2) % 3;
    for (let t = 0; t < mesh.indices.length; t += 3) {
      for (let k = 0; k < 3; k++) {
        const j = mesh.indices[t + k] * 3;
        verts[k].set(
          (mesh.positions[j] - grid.origin[0]) / grid.step,
          (mesh.positions[j + 1] - grid.origin[1]) / grid.step,
          (mesh.positions[j + 2] - grid.origin[2]) / grid.step,
        );
      }
      tri.getNormal(normal);
      const w = normal.getComponent(axis);
      if (Math.abs(w) < 1e-9) continue;
      const au = tri.a.getComponent(u),
        av = tri.a.getComponent(v),
        aw = tri.a.getComponent(axis);
      const bu = tri.b.getComponent(u),
        bv = tri.b.getComponent(v);
      const cu = tri.c.getComponent(u),
        cv = tri.c.getComponent(v);
      const loU = Math.max(0, Math.floor(Math.min(au, bu, cu)));
      const hiU = Math.min(n[u] - 1, Math.floor(Math.max(au, bu, cu)));
      const loV = Math.max(0, Math.floor(Math.min(av, bv, cv)));
      const hiV = Math.min(n[v] - 1, Math.floor(Math.max(av, bv, cv)));
      const nu = normal.getComponent(u),
        nv = normal.getComponent(v);
      const dominant = Math.abs(w) >= Math.max(Math.abs(nu), Math.abs(nv));
      const sign = Math.sign(w);
      // A regra de aresta semiaberta conta uma diagonal compartilhada só uma vez.
      const edge = (x: number, y: number, dx: number, dy: number, px: number, py: number) => {
        const e = sign * (dx * (py - y) - dy * (px - x));
        return e > 0 || (e === 0 && (sign * dy > 0 || (dy === 0 && sign * dx < 0)));
      };
      for (let j = loV; j <= hiV; j++)
        for (let i = loU; i <= hiU; i++) {
          const x = i + 0.5,
            y = j + 0.5,
            base = i * stride[u] + j * stride[v];
          const h = aw - (nu * (x - au) + nv * (y - av)) / w;
          if (
            edge(au, av, bu - au, bv - av, x, y) &&
            edge(bu, bv, cu - bu, cv - bv, x, y) &&
            edge(cu, cv, au - cu, av - cv, x, y)
          ) {
            const k = Math.ceil(h - 0.5);
            if (k >= 0 && k < n[axis]) delta[base + k * stride[axis]] += sign;
          }
          if (!dominant) continue;
          // A variação da altura do plano sobre a célula é de até um passo.
          coord[u] = i;
          coord[v] = j;
          for (
            let k = Math.max(0, Math.floor(h) - 1);
            k <= Math.min(n[axis] - 1, Math.floor(h) + 1);
            k++
          ) {
            const id = base + k * stride[axis];
            if (surface[id]) continue;
            coord[axis] = k;
            box.min.fromArray(coord);
            box.max.copy(box.min).addScalar(1);
            if (box.intersectsTriangle(tri)) surface[id] = 1;
          }
        }
    }
    for (let j = 0; j < n[v]; j++)
      for (let i = 0; i < n[u]; i++) {
        const base = i * stride[u] + j * stride[v];
        let total = 0,
          front = 0;
        for (let k = 0; k < n[axis]; k++) total += delta[base + k * stride[axis]];
        for (let k = 0; k < n[axis]; k++) {
          const id = base + k * stride[axis];
          front += delta[id];
          if (front * (front - total) > 0) insideAxes[id]++;
        }
      }
  }
  for (let i = 0; i < count; i++) if (insideAxes[i] === 3) surface[i] = 1;
  return surface;
}

export class StructuralDamage {
  private grid: Grid;
  private original: Uint8Array;
  private materialCells: number;
  private removedCells = 0;
  constructor(mesh: MaterialMesh) {
    this.grid = gridFor(mesh);
    this.original = rasterize(mesh, this.grid);
    this.materialCells = this.original.reduce((sum, cell) => sum + cell, 0);
  }
  get originalVolume() {
    return this.materialCells * this.grid.step ** 3;
  }
  get removedVolume() {
    return this.removedCells * this.grid.step ** 3;
  }
  get percent() {
    return this.materialCells ? (100 * this.removedCells) / this.materialCells : 0;
  }

  // Medir a geometria remanescente, sem acumular estimativas por disparo.
  measureRemaining(mesh: MaterialMesh) {
    const current = rasterize(mesh, this.grid);
    let missing = 0;
    for (let i = 0; i < current.length; i++) if (this.original[i] && !current[i]) missing++;
    this.removedCells = missing;
  }
}

// Só volta a voxelizar quando a malha jogável muda. Personagem, drone e efeitos
// ficam fora da árvore que representa a estrutura.

export function structuralMesh(object: Object3D): object is Mesh {
  if (!(object instanceof Mesh)) return false;
  for (let node: Object3D | null = object; node; node = node.parent) {
    if (node.userData.decorativo || node.userData.structural === false) return false;
  }
  return true;
}

export function watchStructure(root: Object3D, geometry: () => MaterialMesh) {
  function state() {
    root.updateWorldMatrix(true, true);
    const result: unknown[] = [];
    root.traverseVisible((node) => {
      if (!structuralMesh(node)) return;
      const g = node.geometry,
        p = g.getAttribute('position'),
        idx = g.index;
      if (!p) return;
      result.push(
        node,
        g,
        p,
        'version' in p ? p.version : p.data.version,
        idx,
        idx?.version,
        ...node.matrixWorld.elements,
      );
      if (node instanceof InstancedMesh)
        result.push(node.count, node.instanceMatrix, node.instanceMatrix.version);
    });
    return result;
  }
  let prior = state();
  const damage = new StructuralDamage(geometry());
  return () => {
    const next = state();
    if (next.length !== prior.length || next.some((v, i) => v !== prior[i])) {
      damage.measureRemaining(geometry());
      prior = next;
    }
    return damage;
  };
}
