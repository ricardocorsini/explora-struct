import type { PilotId } from './pilots';
import type { Attempt } from './attempts';
import type { RecordResult } from './records';
import type { ImportInfo } from '../import/units';
import type { InspectionPreset } from './inspection-camera';
import type { InspectionSectionControls, SectionAxis } from './inspection-section';
import type { InspectionVisibilityState } from './inspection-visibility';
import { initialMeasurement, type MeasurementView } from './inspection-measure';
import { inspectionOpacity, type InspectionStyle } from './inspection-styles';
import { initialInspectionViews, type InspectionViewsState } from './inspection-views';
import { initialMinimap, type MinimapState } from './minimap';
import type { IfcPieceDetails, IfcSpatialIndex } from '../import/ifc-data';
import { allIfc, type IfcFilters } from './ifc-tree';
import type { TutorialProgress } from './tutorial';
export type Phase =
  'pilots' | 'import' | 'loading' | 'menu' | 'playing' | 'paused' | 'inspecting' | 'won' | 'lost' | 'placing' | 'tutorial-complete' | 'fatal';
export type Mode = 'game' | 'tour';
export type ImportAction = 'inspect' | 'play' | 'menu';
export type CutSize = 'drone' | 'pilot';
export type Tool = 'pulse' | 'cutter';
export type InspectionPieceView =
  | { format: 'GLB'; name: string | null; instanceId?: number }
  | ({ format: 'IFC'; expressId: number } &
    ({ status: 'loading' | 'unavailable' } | { status: 'ready'; details: IfcPieceDetails }));
export interface View {
  pilot: PilotId;
  previewPilot: PilotId;
  tool: Tool | null;
  largeCharges: number;
  largeCut: boolean;
  phase: Phase;
  importInfo: ImportInfo | null;
  adjustingUnits: boolean;
  mode: Mode;
  tutorial: TutorialProgress | null;
  tutorialPad: boolean;
  gameReady: boolean;
  inspectionEntry: 'model' | 'walk';
  inspectionPreset: InspectionPreset;
  inspectionPiece: InspectionPieceView | null;
  inspectionVisibility: InspectionVisibilityState;
  inspectionViews: InspectionViewsState;
  minimap: MinimapState;
  inspectionMeasure: MeasurementView;
  inspectionStyle: InspectionStyle;
  inspectionOpacity: number;
  inspectionIfc: IfcSpatialIndex | null;
  inspectionIfcOpen: boolean;
  inspectionIfcFilters: IfcFilters;
  inspectionIfcNotice: string;
  inspectionSection: InspectionSectionControls | null;
  inspectionSectionAxes: readonly SectionAxis[];
  model: string;
  original: boolean;
  complete: number;
  total: number;
  damagePercent: number | null;
  originalVolume: number;
  removedVolume: number;
  lastAttempt: Attempt | null;
  hearts: number;
  time: number;
  splits: readonly number[];
  record: readonly number[] | null;
  recordResult: RecordResult | null;
  aim: boolean;
  target: boolean;
  droneEquipped: boolean;
  flying: boolean;
  airAlert: 'warning' | 'turn' | null;
  ledge: 'hanging' | 'climbing' | null;
  flightHeight: number;
  flightState: 'thrust' | 'coast' | 'landed';
  hint: string;
  error: string;
  busy: string;
  sound: boolean;
  pad: boolean;
  locked: boolean;
}
export const initialView: View = {
  phase: 'loading',
  pilot: 'explorer',
  previewPilot: 'explorer',
  tool: null,
  largeCharges: 0,
  largeCut: false,
  importInfo: null,
  adjustingUnits: false,
  mode: 'game',
  tutorial: null,
  tutorialPad: false,
  gameReady: false,
  inspectionEntry: 'model',
  inspectionPreset: 'perspective',
  inspectionPiece: null,
  inspectionVisibility: 'all',
  inspectionViews: initialInspectionViews,
  minimap: initialMinimap,
  inspectionMeasure: initialMeasurement,
  inspectionStyle: 'original',
  inspectionOpacity: inspectionOpacity.initial,
  inspectionIfc: null,
  inspectionIfcOpen: false,
  inspectionIfcFilters: allIfc,
  inspectionIfcNotice: '',
  inspectionSection: null,
  inspectionSectionAxes: [],
  model: 'Estação Maré',
  original: true,
  complete: 0,
  total: 0,
  damagePercent: null,
  originalVolume: 0,
  removedVolume: 0,
  lastAttempt: null,
  hearts: 3,
  time: 0,
  splits: [],
  record: null,
  recordResult: null,
  aim: false,
  target: false,
  droneEquipped: true,
  flying: false,
  ledge: null,
  airAlert: null,
  flightHeight: 0,
  flightState: 'coast',
  hint: '',
  error: '',
  busy: 'Preparando a estação…',
  sound: true,
  pad: false,
  locked: false,
};
