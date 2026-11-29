import * as T from 'three';
import type { IfcSpatialElement } from '../import/ifc-data';
import type { ModelScene } from './model-scene';

export const minimapSize = { width: 288, height: 184, margin: 13 } as const;
export type MinimapKey = 'all' | number;
export interface MapPoint { x: number; z: number }
interface MapProjection { scale: number; left: number; top: number }
export interface MinimapLayer {
  key: MinimapKey;
  title: string;
  elevation: number;
  bounds: T.Box3;
  drawing: HTMLCanvasElement;
}
export interface MinimapData {
  layers: MinimapLayer[];
  projection: MapProjection;
  minY: number;
  height: number;
}
export interface MinimapTrack extends MapPoint {
  y: number;
  bearing: number;
  kind: 'pilot' | 'drone';
  layer: MinimapKey;
}
export interface MinimapState {
  open: boolean;
  busy: boolean;
  error: string;
  data: MinimapData | null;
  layer: MinimapKey;
  target: MapPoint | null;
  track: MinimapTrack | null;
}
export const initialMinimap: MinimapState = {
  open: false, busy: false, error: '', data: null, layer: 'all', target: null, track: null,
};

export function mapProjection(box: T.Box3): MapProjection {
  const { width, height, margin } = minimapSize;
  const size = box.getSize(new T.Vector3()), center = box.getCenter(new T.Vector3());
  const scale = Math.min((width - margin * 2) / Math.max(0.001, size.x),
    (height - margin * 2) / Math.max(0.001, size.z));
  return { scale, left: width / 2 - center.x * scale, top: height / 2 - center.z * scale };
}
export const mapPixel = ({ x, z }: MapPoint, p: MapProjection) =>
  ({ x: p.left + x * p.scale, y: p.top + z * p.scale });
export const mapWorld = (x: number, y: number, p: MapProjection): MapPoint =>
  ({ x: (x - p.left) / p.scale, z: (y - p.top) / p.scale });

export function activeMapLayer(
  layers: readonly Pick<MinimapLayer, 'key' | 'elevation'>[], y: number, previous: MinimapKey = 'all',
): MinimapKey {
  let found: typeof layers[number] | undefined;
  let lowest: typeof layers[number] | undefined;
  for (const layer of layers) {
    if (layer.key === 'all') continue;
    if (!lowest || layer.elevation < lowest.elevation) lowest = layer;
    // Uma pequena folga no nível anterior evita piscar enquanto o piloto encosta no piso.
    if (y + (layer.key === previous ? 0.21 : 0.07) < layer.elevation) continue;
    if (!found || layer.elevation > found.elevation) found = layer;
  }
  return found?.key ?? lowest?.key ?? 'all';
}

function drawLayer(coverage: Path2D, detail: Path2D, lines: Path2D) {
  const canvas = document.createElement('canvas');
  canvas.width = minimapSize.width;
  canvas.height = minimapSize.height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw Error('Não foi possível desenhar a planta.');
  ctx.fillStyle = '#294e51';
  ctx.fill(coverage);
  // Traça a borda da união das faces projetadas, sem mostrar a triangulação interna.
  const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const data = pixels.data, w = canvas.width, row = w * 4;
  for (let y = 1; y < canvas.height - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * row + x * 4 + 3;
    if (data[i] === 0 || (data[i - 4] > 100 && data[i + 4] > 100 &&
        data[i - row] > 100 && data[i + row] > 100)) continue;
    data[i - 3] = 134; data[i - 2] = 187; data[i - 1] = 182;
  }
  ctx.putImageData(pixels, 0, 0);
  ctx.fillStyle = '#86bbb477';
  ctx.fill(detail);
  ctx.strokeStyle = '#87bcb58f';
  ctx.lineWidth = 0.9;
  ctx.stroke(lines);
  return canvas;
}

class PlanDraft {
  readonly bounds = new T.Box3();
  readonly coverage = new Path2D();
  readonly detail = new Path2D();
  readonly lines = new Path2D();
  readonly planes = new Map<number, { area: number; moment: number }>();
  constructor(readonly key: MinimapKey, readonly title: string) {}

  storeyHeight() {
    let best: { area: number; moment: number } | undefined;
    for (const plane of this.planes.values())
      if (!best || plane.area > best.area || (plane.area === best.area &&
          plane.moment / plane.area < best.moment / best.area)) best = plane;
    return best ? best.moment / best.area : this.bounds.min.y;
  }
}

/** A planta é um instantâneo da geometria, em metros no referencial do cenário. */
export function buildMinimap(scene: ModelScene): MinimapData {
  const { asset, box } = scene, projection = mapProjection(box);
  const all = new PlanDraft('all', 'Planta geral');
  const drafts = new Map(asset.ifcSpatial?.storeys.map((s) => [s.expressId, new PlanDraft(s.expressId, s.name)]));
  const elements = new Map(asset.ifcSpatial?.elements.map((e) => [e.expressId, e]));
  const world = new T.Matrix4();
  const a = new T.Vector3(), b = new T.Vector3(), c = new T.Vector3();
  const detailSpan = box.getSize(new T.Vector3()).length() * 0.12;
  const floorPlane = /^Ifc(Slab|Covering|Plate)(StandardCase|ElementedCase)?$/i;
  const drafting = (layer: PlanDraft, cls: string | null, yNormal: number, width: number) => {
    layer.bounds.expandByPoint(a).expandByPoint(b).expandByPoint(c);
    const ax = projection.left + a.x * projection.scale, ay = projection.top + a.z * projection.scale;
    const bx = projection.left + b.x * projection.scale, by = projection.top + b.z * projection.scale;
    const cx = projection.left + c.x * projection.scale, cy = projection.top + c.z * projection.scale;
    if (Math.abs(yNormal) * projection.scale ** 2 < 0.07) {
      layer.lines.moveTo(ax, ay); layer.lines.lineTo(bx, by); layer.lines.lineTo(cx, cy); layer.lines.closePath();
      return;
    }
    const trace = (path: Path2D) => {
      path.moveTo(ax, ay);
      // Mesmo sinal da projeção para as faces superiores e inferiores não se cancelarem.
      if (yNormal > 0) { path.lineTo(cx, cy); path.lineTo(bx, by); }
      else { path.lineTo(bx, by); path.lineTo(cx, cy); }
      path.closePath();
    };
    trace(layer.coverage);
    const floor = cls !== null && floorPlane.test(cls);
    if ((cls !== null && !floor && !/^(IfcRoof)(StandardCase|ElementedCase)?$/.test(cls)) ||
        (cls === null && width < detailSpan)) trace(layer.detail);
    if (layer.key !== 'all' && floor && yNormal > 0 && Math.max(a.y, b.y, c.y) - Math.min(a.y, b.y, c.y) < 0.06) {
      const area = yNormal * 0.5, height = (a.y + b.y + c.y) / 3;
      const key = Math.round(height / 0.04);
      const sum = layer.planes.get(key) ?? { area: 0, moment: 0 };
      sum.area += area; sum.moment += area * height;
      layer.planes.set(key, sum);
    }
  };
  const span = new T.Vector3();
  const meshBounds = new T.Box3();
  asset.content.updateWorldMatrix(true, true);
  asset.content.traverseVisible((object) => {
    if (!(object instanceof T.Mesh) || object.userData.decorativo) return;
    const geometry = object.geometry, position = geometry.getAttribute('position');
    if (!position) return;
    const ix = geometry.index, total = ix?.count ?? position.count;
    if (!geometry.boundingBox) geometry.computeBoundingBox();
    const sourceBounds = geometry.boundingBox;
    const owners = asset.ifcFaceOwners?.get(object);
    const vertex = (i: number, vector: T.Vector3) => object.getVertexPosition(ix ? ix.getX(i) : i, vector).applyMatrix4(world);
    const drawRange = (start: number, end: number, source: IfcSpatialElement | undefined, width: number, mirror: boolean) => {
      const draft = source?.storeyId == null ? undefined : drafts.get(source.storeyId);
      for (let i = start; i + 2 < end; i += 3) {
        vertex(i, a); vertex(i + (mirror ? 2 : 1), b); vertex(i + (mirror ? 1 : 2), c);
        const normalY = (b.z - a.z) * (c.x - a.x) - (b.x - a.x) * (c.z - a.z);
        drafting(all, source?.ifcClass ?? null, normalY, width);
        if (draft) drafting(draft, source?.ifcClass ?? null, normalY, width);
      }
    };
    for (let instance = 0; instance < (object instanceof T.InstancedMesh ? object.count : 1); instance++) {
      if (object instanceof T.InstancedMesh) {
        object.getMatrixAt(instance, world);
        world.premultiply(object.matrixWorld);
      } else world.copy(object.matrixWorld);
      const width = sourceBounds ? meshBounds.copy(sourceBounds).applyMatrix4(world).getSize(span).length() : Infinity;
      const mirror = world.determinant() < 0;
      if (!owners?.length) drawRange(0, total, undefined, width, mirror);
      else for (let j = 0; j < owners.length; j += 2)
        drawRange(owners[j] * 3, Math.min(total, (owners[j + 2] ?? total / 3) * 3),
          elements.get(owners[j + 1]), width, mirror);
    }
  });
  const layers = [...drafts.values()].filter((layer) => !layer.bounds.isEmpty())
    .sort((a, b) => a.storeyHeight() - b.storeyHeight() || a.title.localeCompare(b.title, 'pt-BR'));
  const duplicates = new Set(layers.filter((l, i) => layers.findIndex((k) => k.title === l.title) !== i).map((l) => l.title));
  return {
    projection, minY: box.min.y, height: box.max.y - box.min.y,
    layers: [all, ...layers].map((layer) => ({
      key: layer.key,
      title: duplicates.has(layer.title) && layer.key !== 'all' ? layer.title + ' · #' + layer.key : layer.title,
      elevation: layer.bounds.isEmpty() ? box.min.y : layer.storeyHeight(),
      bounds: layer.bounds.isEmpty() ? box.clone() : layer.bounds,
      drawing: drawLayer(layer.coverage, layer.detail, layer.lines),
    })),
  };
}
