import type { PilotId } from './pilots';
import type { Attempt } from './attempts';
import type { ImportInfo } from '../import/units';
export type Phase =
  'pilots' | 'import' | 'loading' | 'menu' | 'playing' | 'paused' | 'won' | 'lost' | 'placing' | 'fatal';
export type Mode = 'game' | 'tour';
export type CutSize = 'drone' | 'pilot';
export type Tool = 'pulse' | 'cutter';
export interface View {
  pilot: PilotId;
  previewPilot: PilotId;
  tool: Tool | null;
  largeCharges: number;
  largeCut: boolean;
  phase: Phase;
  importInfo: ImportInfo | null;
  mode: Mode;
  model: string;
  original: boolean;
  complete: number;
  total: number;
  damagePercent: number | null;
  originalVolume: number;
  removedVolume: number;
  lastAttempt: Attempt | null;
  hearts: number;
  seconds: number;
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
  mode: 'game',
  model: 'Estação Maré',
  original: true,
  complete: 0,
  total: 3,
  damagePercent: null,
  originalVolume: 0,
  removedVolume: 0,
  lastAttempt: null,
  hearts: 3,
  seconds: 0,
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
export const fmtTime = (s: number) =>
  Math.floor(s / 60)
    .toString()
    .padStart(2, '0') +
  ':' +
  Math.floor(s % 60)
    .toString()
    .padStart(2, '0');
