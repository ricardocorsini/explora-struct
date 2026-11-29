import { inspectionPresets, type InspectionCameraState } from './inspection-camera';
import type { InspectionSectionState } from './inspection-section';
import { inspectionStyles, type InspectionStyle } from './inspection-styles';
import type { InspectionVisibilitySnapshot, StoredInspectionKey } from './inspection-visibility';
import type { IfcFilters } from './ifc-tree';

export const viewNameLimit = 80;
export const noteTextLimit = 1200;
type Point = [number, number, number];
export type InspectionNoteAnchor = { kind: 'point'; point: Point } | { kind: 'ifc'; globalId: string; point: Point };
export interface InspectionNote {
  text: string;
  anchor: InspectionNoteAnchor;
}
export interface InspectionViewState {
  camera: InspectionCameraState;
  section: InspectionSectionState | null;
  visibility: InspectionVisibilitySnapshot;
  filters: IfcFilters;
  style: InspectionStyle;
  opacity: number;
}
export interface SavedInspectionView {
  id: string;
  name: string;
  state: InspectionViewState;
  note: InspectionNote | null;
}
export interface InspectionViewsState {
  open: boolean;
  items: SavedInspectionView[];
  active: string | null;
  selection: InspectionNoteAnchor | null;
  draftPoint: InspectionNoteAnchor | null;
  picking: boolean;
  notice: string;
  error: string;
}
export const initialInspectionViews: InspectionViewsState = {
  open: false, items: [], active: null, selection: null, draftPoint: null, picking: false, notice: '', error: '',
};

export const inspectionViewKey = (modelId: string, metres: number) =>
  'explorastruct.views.v1.' + JSON.stringify([modelId, metres]);
const record = (item: unknown): item is Record<string, unknown> =>
  !!item && typeof item === 'object' && !Array.isArray(item);
const numeric = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);
const index = (n: unknown) => numeric(n) && Number.isSafeInteger(n) && n >= 0;
const text = (s: unknown, max: number): s is string => typeof s === 'string' && s.length <= max && !!s.trim();
const point = (p: unknown): p is Point => Array.isArray(p) && p.length === 3 && p.every(numeric);

function camera(item: unknown) {
  if (!record(item) || !record(item.frame)) return false;
  const { preset, aspect, zoom, position, target } = item;
  const { min, max } = item.frame;
  return typeof preset === 'string' && Object.hasOwn(inspectionPresets, preset) &&
    numeric(aspect) && aspect > 0 && numeric(zoom) && zoom >= 0.05 && zoom <= 100 &&
    point(position) && point(target) && position.some((n, i) => n !== target[i]) &&
    point(min) && point(max) && min.every((n, i) => n <= max[i]);
}
const section = (s: unknown) => s === null || (record(s) && (s.axis === 'x' || s.axis === 'y' || s.axis === 'z') &&
  numeric(s.position) && typeof s.inverted === 'boolean');
function part(key: unknown): key is StoredInspectionKey {
  return record(key) && (key.format === 'IFC' ? index(key.expressId) :
    key.format === 'GLB' && index(key.meshIndex) && (key.instanceId === undefined || index(key.instanceId)));
}
const visibility = (mask: unknown) => record(mask) && Array.isArray(mask.hidden) && mask.hidden.every(part) &&
  (mask.isolated === null || part(mask.isolated));
const filters = (f: unknown) => record(f) && (f.floor === 'all' || f.floor === 'unassigned' || index(f.floor)) &&
  (f.category === null || typeof f.category === 'string');
function note(item: unknown) {
  return item === null || (record(item) && text(item.text, noteTextLimit) && record(item.anchor) &&
    point(item.anchor.point) && (item.anchor.kind === 'point' || item.anchor.kind === 'ifc' && text(item.anchor.globalId, 150)));
}
function savedView(item: unknown): item is SavedInspectionView {
  if (!record(item) || !record(item.state)) return false;
  const state = item.state;
  return text(item.id, 150) && text(item.name, viewNameLimit) && camera(state.camera) && section(state.section) &&
    visibility(state.visibility) && filters(state.filters) && note(item.note) &&
    typeof state.style === 'string' && Object.hasOwn(inspectionStyles, state.style) && numeric(state.opacity);
}

type ViewStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

/** Cada chave representa uma geometria idêntica na mesma escala física, sem depender do nome. */
export class InspectionViewStore {
  constructor(private storage: () => ViewStorage = () => localStorage) {}

  read(key: string): SavedInspectionView[] {
    try {
      const raw: unknown = JSON.parse(this.storage().getItem(key) ?? '[]');
      return Array.isArray(raw) ? raw.filter(savedView) : [];
    } catch {
      return [];
    }
  }

  add(key: string, name: string, state: InspectionViewState, note: InspectionNote | null) {
    const id = globalThis.crypto?.randomUUID?.() ?? Date.now().toString(36) + '-' + Math.random().toString(36).slice(2);
    const item = { id, name: name.trim(), state, note };
    if (!savedView(item)) return null;
    const items = this.write(key, [item, ...this.read(key)]);
    return items ? { items, id } : null;
  }

  rename(key: string, id: string, name: string) {
    const title = name.trim(), items = this.read(key);
    if (!text(title, viewNameLimit) || !items.some((item) => item.id === id)) return null;
    return this.write(key, items.map((item) => item.id === id ? { ...item, name: title } : item));
  }

  remove(key: string, id: string) {
    return this.write(key, this.read(key).filter((item) => item.id !== id));
  }

  private write(key: string, items: SavedInspectionView[]) {
    try {
      const storage = this.storage();
      if (items.length) storage.setItem(key, JSON.stringify(items));
      else storage.removeItem(key);
      return items;
    } catch {
      return null;
    }
  }
}
