export const inspectionStyles = {
  original: 'Materiais originais',
  edges: 'Arestas',
  ifc: 'Cores por classe IFC',
  transparent: 'Transparência',
} as const;
export type InspectionStyle = keyof typeof inspectionStyles;
export const inspectionOpacity = { min: 15, max: 100, initial: 45 } as const;

const classPalette: Readonly<Record<string, string>> = {
  IfcBeam: '#f0b85d',
  IfcColumn: '#44c7a7',
  IfcSlab: '#6e9ff4',
  IfcWall: '#d87e92',
  IfcFooting: '#bb9c76',
  IfcDoor: '#bc91e7',
  IfcWindow: '#69c6df',
  IfcRoof: '#a9bc68',
  IfcStair: '#ec956d',
};
const otherColors = ['#e0c46f', '#da8fbf', '#7cacf0', '#a9aeef', '#75c4a4', '#d59e73', '#88babb', '#c5c077'];

export function ifcStyleColor(category: string | null) {
  if (!category || category === 'unknown') return '#a2acb0';
  const base = category.replace(/(?:StandardCase|ElementedCase)$/, '');
  if (Object.hasOwn(classPalette, base)) return classPalette[base];
  let hash = 0;
  for (let i = 0; i < base.length; i++) hash = (Math.imul(31, hash) + base.charCodeAt(i)) >>> 0;
  return otherColors[hash % otherColors.length];
}
