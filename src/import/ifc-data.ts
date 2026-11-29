import type { LengthUnit } from './units';

export interface IfcBatch {
  structural: boolean;
  cuttable: boolean;
  color: [number, number, number, number];
  positions: Float32Array;
  normals: Float32Array;
  indices: Uint32Array;
}
export type IfcMessage =
  | { type: 'progress'; text: string }
  | { type: 'error'; message: string }
  | { type: 'ready'; batches: IfcBatch[]; schema: string; unit: LengthUnit | null; modelId: string };
