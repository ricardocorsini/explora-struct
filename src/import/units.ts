export type ModelFormat = 'GLB' | 'IFC';
export const metreFactors = { m: 1, cm: 0.01, mm: 0.001 } as const;
export type UnitChoice = keyof typeof metreFactors | 'file';
export interface LengthUnit {
  label: string;
  metres: number;
}
export interface ImportInfo {
  filename: string;
  format: ModelFormat;
  schema?: string;
  declared: LengthUnit | null;
  /** Largura, profundidade e altura da geometria nas unidades numéricas da origem. */
  dimensions: [number, number, number] | null;
  choice: UnitChoice | null;
}
export const MAX_TRIANGLES = 400_000;
export const MAX_BYTES = 64 * 1024 * 1024;
export const MAX_DIAGONAL = 2500;
export function metresPerUnit(choice: UnitChoice | null, declared: LengthUnit | null) {
  if (choice === null) return null;
  return choice === 'file' ? (declared?.metres ?? null) : metreFactors[choice];
}
export function modelFormat(filename: string): ModelFormat {
  if (/\.glb$/i.test(filename)) return 'GLB';
  if (/\.ifc$/i.test(filename)) return 'IFC';
  throw Error(
    'Escolha um arquivo .glb ou .ifc (IFC-SPF). Extraia o modelo se ele estiver em um ZIP.',
  );
}
