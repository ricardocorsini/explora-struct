import type { LengthUnit } from './units';

export interface IfcBatch {
  structural: boolean;
  cuttable: boolean;
  color: [number, number, number, number];
  positions: Float32Array;
  normals: Float32Array;
  indices: Uint32Array;
  /** Pares [primeiro triângulo, expressID], em ordem. O próximo par delimita o intervalo. */
  faceOwners: Uint32Array;
}
export interface IfcPropertyGroup {
  name: string;
  fields: { name: string; value: string }[];
}
export interface IfcPieceDetails {
  expressId: number;
  name: string | null;
  ifcClass: string | null;
  elementType: string | null;
  storey: string | null;
  globalId: string | null;
  groups: IfcPropertyGroup[];
}
export interface IfcStorey {
  expressId: number;
  name: string;
  elevation: number | null;
}
export interface IfcSpatialElement {
  expressId: number;
  storeyId: number | null;
  ifcClass: string | null;
  name: string | null;
  globalId: string | null;
}
export interface IfcSpatialIndex {
  storeys: IfcStorey[];
  elements: IfcSpatialElement[];
}
export type IfcRequest =
  | { type: 'geometry'; file: File }
  | { type: 'details'; expressId: number; file?: File };
export type IfcMessage =
  | { type: 'progress'; text: string }
  | { type: 'error'; message: string }
  | { type: 'ready'; batches: IfcBatch[]; schema: string; unit: LengthUnit | null; modelId: string; spatial: IfcSpatialIndex }
  | { type: 'details'; details: IfcPieceDetails }
  | { type: 'details-error'; expressId: number; message: string };

export function ifcFaceOwner(owners: Uint32Array, face: number, triangles: number) {
  if (!Number.isInteger(face) || face < 0 || face >= triangles) return undefined;
  let low = 0, high = owners.length / 2;
  while (low < high) {
    const i = (low + high) >>> 1;
    if (owners[2 * i] <= face) low = i + 1;
    else high = i;
  }
  return low ? owners[2 * low - 1] : undefined;
}
