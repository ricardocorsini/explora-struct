import * as T from 'three';

export const sectionAxisLabels = { y: 'Horizontal', x: 'Vertical X', z: 'Vertical Z' } as const;
export type SectionAxis = keyof typeof sectionAxisLabels;
export const sectionSteps = 1000;
const axes = Object.keys(sectionAxisLabels) as SectionAxis[];

/** Coordenada do plano em metros, no mesmo referencial da cena importada. */
export interface InspectionSectionState {
  axis: SectionAxis;
  position: number;
  inverted: boolean;
}
export type InspectionSectionControls = InspectionSectionState & { step: number };

export class InspectionSection {
  readonly availableAxes: readonly SectionAxis[];
  private readonly bounds: T.Box3;
  private readonly equation = new T.Plane();
  private readonly activePlanes = [this.equation];
  private state: InspectionSectionState | null = null;

  constructor(bounds: T.Box3) {
    this.bounds = bounds.clone();
    this.availableAxes = bounds.isEmpty() ? [] : axes.filter((axis) =>
      Number.isFinite(bounds.max[axis] - bounds.min[axis]) && bounds.max[axis] > bounds.min[axis]);
  }

  get plane() { return this.state ? this.equation : null; }
  get planes() { return this.state ? this.activePlanes : []; }

  select(axis: SectionAxis) {
    if (!this.availableAxes.includes(axis) || this.state?.axis === axis) return;
    this.set(axis, sectionSteps / 2, false);
  }

  move(step: number) {
    if (!this.state || !Number.isFinite(step)) return;
    this.set(this.state.axis, Math.round(T.MathUtils.clamp(step, 0, sectionSteps)), this.state.inverted);
  }

  invert() {
    if (!this.state) return;
    this.state = { ...this.state, inverted: !this.state.inverted };
    this.equation.negate();
  }

  clear() { this.state = null; }

  snapshot() { return this.state ? { ...this.state } : null; }

  restore(state: InspectionSectionState | null) {
    if (!state || !this.availableAxes.includes(state.axis) || !Number.isFinite(state.position)) {
      this.clear();
      return;
    }
    const { axis, inverted } = state;
    const position = T.MathUtils.clamp(state.position, this.bounds.min[axis], this.bounds.max[axis]);
    this.apply(axis, position, inverted);
  }

  controls(): InspectionSectionControls | null {
    const state = this.snapshot();
    if (!state) return null;
    const min = this.bounds.min[state.axis], max = this.bounds.max[state.axis];
    return { ...state, step: Math.round(sectionSteps * (state.position - min) / (max - min)) };
  }

  mayShow(bounds: T.Box3) {
    if (!this.state) return true;
    const { axis, position, inverted } = this.state;
    return inverted ? bounds.max[axis] >= position : bounds.min[axis] <= position;
  }

  private set(axis: SectionAxis, step: number, inverted: boolean) {
    const position = T.MathUtils.lerp(this.bounds.min[axis], this.bounds.max[axis], step / sectionSteps);
    this.apply(axis, position, inverted);
  }

  private apply(axis: SectionAxis, position: number, inverted: boolean) {
    this.state = { axis, position, inverted };
    // O Three.js descarta o semiespaço negativo. Por padrão ficam as coordenadas menores.
    const sign = inverted ? 1 : -1;
    this.equation.normal.set(0, 0, 0);
    this.equation.normal[axis] = sign;
    this.equation.constant = -sign * position;
  }
}
