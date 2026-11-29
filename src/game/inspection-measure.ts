import * as T from 'three';
import { inspectionDepth, type InspectionProjection, type InspectionSnapPoint, type SnapKind } from './inspection-snap';

export const measurementUnits = ['m', 'cm', 'mm'] as const;
export type MeasureUnit = typeof measurementUnits[number];
export const snapLabels: Record<SnapKind, string> = { vertex: 'Vértice', edge: 'Aresta', surface: 'Superfície' };
export const snapRadius = { pointer: 12, touch: 18 };
export interface MeasurementLengths {
  distance: number;
  horizontal: number;
  rise: number;
}
export interface MeasurementResult extends MeasurementLengths { id: number }
export interface MeasurementView {
  active: boolean;
  unit: MeasureUnit;
  step: 1 | 2;
  snap: SnapKind | null;
  results: readonly MeasurementResult[];
}
export const initialMeasurement: MeasurementView = { active: false, unit: 'm', step: 1, snap: null, results: [] };
const formats = {
  m: new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 4 }),
  cm: new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 2 }),
  mm: new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 }),
};
const factor = { m: 1, cm: 100, mm: 1000 };
const halfStep = { m: 0.00005, cm: 0.005, mm: 0.05 };

export function measureLengths(a: T.Vector3, b: T.Vector3): MeasurementLengths {
  const horizontal = Math.hypot(b.x - a.x, b.z - a.z), rise = b.y - a.y;
  return { distance: Math.hypot(horizontal, rise), horizontal, rise };
}

export function formatMeasuredLength(metres: number, unit: MeasureUnit, signed = false) {
  const converted = metres * factor[unit];
  const value = Math.abs(converted) < halfStep[unit] ? 0 : converted;
  const display = formats[unit].format(value);
  return (signed && value > 0 ? '+' : '') + display + ' ' + unit;
}

function svgElement<K extends keyof SVGElementTagNameMap>(kind: K, cls: string): SVGElementTagNameMap[K] {
  const element = document.createElementNS('http://www.w3.org/2000/svg', kind);
  element.setAttribute('class', cls);
  return element;
}

function attributes(node: SVGElement, values: Record<string, number | string>) {
  for (const [key, value] of Object.entries(values)) node.setAttribute(key, String(value));
}

type ScreenPoint = { x: number; y: number };
type Segment = ReturnType<typeof makeSegment>;

function makeSegment(cls: string) {
  const group = svgElement('g', cls);
  const line = svgElement('line', 'measure-line');
  const a = svgElement('circle', 'measure-anchor'), b = svgElement('circle', 'measure-anchor');
  const label = svgElement('text', 'measure-label');
  a.setAttribute('r', '4');
  b.setAttribute('r', '4');
  group.append(line, a, b, label);
  return { group, line, a, b, label };
}

function positionDot(dot: SVGCircleElement, point: ScreenPoint | null) {
  dot.style.display = point ? '' : 'none';
  if (point) attributes(dot, { cx: point.x, cy: point.y });
}

function drawSegment(segment: Segment, a: ScreenPoint | null, b: ScreenPoint | null, label?: string) {
  positionDot(segment.a, a);
  positionDot(segment.b, b);
  const both = a && b;
  segment.line.style.display = both ? '' : 'none';
  segment.label.style.display = both && label ? '' : 'none';
  if (both) {
    attributes(segment.line, { x1: a.x, y1: a.y, x2: b.x, y2: b.y });
    attributes(segment.label, { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 - 9, 'text-anchor': 'middle' });
    if (label && segment.label.textContent !== label) segment.label.textContent = label;
  }
}

/** Medidas em coordenadas do mundo e anotações de tela pertencem só à sessão de inspeção. */
export class InspectionMeasurement {
  state: MeasurementView = initialMeasurement;
  private first?: T.Vector3;
  private hover: InspectionSnapPoint | null = null;
  private nextId = 1;
  private readonly entries = new Map<number, { start: T.Vector3; end: T.Vector3; segment: Segment }>();
  private readonly overlay = svgElement('svg', 'inspection-measure-overlay');
  private readonly draft = makeSegment('measure-draft');
  private readonly hoverGroup = svgElement('g', 'measure-hover');
  private readonly hoverDot = svgElement('circle', 'measure-hover-dot');
  private readonly hoverLabel = svgElement('text', 'measure-label');

  constructor(host: HTMLElement) {
    this.overlay.setAttribute('aria-hidden', 'true');
    this.hoverDot.setAttribute('r', '6');
    this.hoverGroup.append(this.hoverDot, this.hoverLabel);
    this.overlay.append(this.draft.group, this.hoverGroup);
    this.hide();
    host.append(this.overlay);
  }

  toggle() {
    this.first = undefined;
    this.hover = null;
    this.state = { ...this.state, active: !this.state.active, step: 1, snap: null };
  }

  setPreview(point: InspectionSnapPoint | null) {
    this.hover = point;
    const snap = point?.kind ?? null;
    if (this.state.snap !== snap) this.state = { ...this.state, snap };
  }

  mark(hit: InspectionSnapPoint) {
    if (!this.state.active) return;
    if (!this.first) {
      this.first = hit.point.clone();
      this.state = { ...this.state, step: 2 };
      return;
    }
    const start = this.first, end = hit.point.clone(), id = this.nextId++;
    const segment = makeSegment('measure-completed');
    this.entries.set(id, { start, end, segment });
    this.overlay.insertBefore(segment.group, this.draft.group);
    this.first = undefined;
    this.state = { ...this.state, step: 1, results: [...this.state.results, { id, ...measureLengths(start, end) }] };
  }

  cancel() {
    if (!this.state.active) return false;
    if (this.first) {
      this.first = undefined;
      this.hover = null;
      this.state = { ...this.state, step: 1, snap: null };
    } else this.toggle();
    return true;
  }

  setUnit(unit: MeasureUnit) {
    if (unit !== this.state.unit && measurementUnits.includes(unit)) this.state = { ...this.state, unit };
  }

  remove(id: number) {
    const entry = this.entries.get(id);
    if (!entry) return;
    entry.segment.group.remove();
    this.entries.delete(id);
    this.state = { ...this.state, results: this.state.results.filter((result) => result.id !== id) };
  }

  draw(camera: InspectionProjection, width: number, height: number, cut?: T.Plane | null) {
    if (!this.state.active && !this.entries.size) {
      this.hide();
      return;
    }
    this.overlay.style.display = '';
    const projected = new T.Vector3();
    const project = (point?: T.Vector3): ScreenPoint | null => {
      if (!point || (cut && cut.distanceToPoint(point) < -1e-6)) return null;
      const depth = inspectionDepth(point, camera);
      if (depth < camera.near || depth > camera.far) return null;
      projected.copy(point).project(camera);
      return { x: (projected.x + 1) * width / 2, y: (1 - projected.y) * height / 2 };
    };
    for (const [id, { start, end, segment }] of this.entries)
      drawSegment(segment, project(start), project(end), 'M' + id);
    const pending = this.state.active ? this.first : undefined;
    const hover = this.state.active ? this.hover : null;
    const target = project(hover?.point);
    drawSegment(this.draft, project(pending), pending ? target : null);
    this.hoverGroup.style.display = target && hover ? '' : 'none';
    if (target && hover) {
      this.hoverGroup.setAttribute('data-snap', hover.kind);
      positionDot(this.hoverDot, target);
      const right = target.x > width - 135;
      attributes(this.hoverLabel, {
        x: target.x + (right ? -11 : 11),
        y: target.y + (target.y < 22 ? 20 : -11),
        'text-anchor': right ? 'end' : 'start',
      });
      const label = snapLabels[hover.kind] +
        (pending ? ' · ' + formatMeasuredLength(pending.distanceTo(hover.point), this.state.unit) : '');
      if (this.hoverLabel.textContent !== label) this.hoverLabel.textContent = label;
    }
  }

  hide() { this.overlay.style.display = 'none'; }
  dispose() { this.overlay.remove(); }
}
