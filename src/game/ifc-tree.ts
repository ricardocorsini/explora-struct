import type { IfcSpatialElement, IfcSpatialIndex } from '../import/ifc-data';

export type IfcFloorFilter = 'all' | 'unassigned' | number;
export interface IfcFilters {
  floor: IfcFloorFilter;
  category: string | null;
}
export const allIfc: IfcFilters = { floor: 'all', category: null };
export const unassigned = 'Sem pavimento';
const names: Readonly<Record<string, string>> = {
  IfcSlab: 'Lajes', IfcBeam: 'Vigas', IfcColumn: 'Pilares', IfcWall: 'Paredes',
  IfcDoor: 'Portas', IfcWindow: 'Janelas', IfcRoof: 'Coberturas', IfcFooting: 'Fundações',
};
const alphabet = new Intl.Collator('pt-BR', { sensitivity: 'base', numeric: true });
const normalized = (value: string) => value.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().trim();
export const categoryKey = (element: IfcSpatialElement) => element.ifcClass ?? 'unknown';
export const categoryLabel = (key: string) =>
  key === 'unknown' ? 'Classe não informada' : names[key] ? names[key] + ' · ' + key : key;
export const elementLabel = (element: IfcSpatialElement) => element.name ?? 'Elemento #' + element.expressId;
export const floorMatches = (element: IfcSpatialElement, floor: IfcFloorFilter) =>
  floor === 'all' || element.storeyId === (floor === 'unassigned' ? null : floor);
export const ifcMatches = (element: IfcSpatialElement, { floor, category }: IfcFilters) =>
  floorMatches(element, floor) && (category === null || categoryKey(element) === category);
export const ifcFilterActive = ({ floor, category }: IfcFilters) => floor !== 'all' || category !== null;

export function ifcCategories(index: IfcSpatialIndex, floor: IfcFloorFilter) {
  const keys = new Set<string>();
  for (const element of index.elements) if (floorMatches(element, floor)) keys.add(categoryKey(element));
  return [...keys].sort((a, b) => alphabet.compare(categoryLabel(a), categoryLabel(b)));
}

export function ifcHierarchy(index: IfcSpatialIndex, filters: IfcFilters, query: string) {
  const search = normalized(query);
  const groups = new Map<number | null, Map<string, IfcSpatialElement[]>>();
  for (const element of index.elements) {
    if (!ifcMatches(element, filters) || (search &&
        !normalized(elementLabel(element)).includes(search) &&
        !element.globalId?.toLowerCase().includes(search) &&
        !('#' + element.expressId).includes(search))) continue;
    const categories = groups.get(element.storeyId) ?? new Map<string, IfcSpatialElement[]>();
    const key = categoryKey(element);
    const elements = categories.get(key);
    if (elements) elements.push(element);
    else categories.set(key, [element]);
    groups.set(element.storeyId, categories);
  }
  return [...groups].map(([storeyId, categories]) => ({
    storeyId,
    categories: [...categories].sort(([a], [b]) => alphabet.compare(categoryLabel(a), categoryLabel(b))).map(
      ([category, elements]) => ({
        category,
        elements: elements.sort((a, b) =>
          alphabet.compare(elementLabel(a), elementLabel(b)) || a.expressId - b.expressId),
      }),
    ),
  }));
}

export function orderedStoreys(index: IfcSpatialIndex) {
  return [...index.storeys].sort((a, b) =>
    (a.elevation ?? Infinity) - (b.elevation ?? Infinity) || alphabet.compare(a.name, b.name) ||
    a.expressId - b.expressId);
}
