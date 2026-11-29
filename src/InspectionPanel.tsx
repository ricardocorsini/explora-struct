import { ArrowLeft, Focus, ScanLine } from 'lucide-react';
import type { Game } from './game/game';
import { inspectionPresets, type InspectionPreset } from './game/inspection-camera';
import type { View } from './game/types';

const presets = Object.keys(inspectionPresets) as InspectionPreset[];

export function InspectionPanel({ game, view }: { game: Game; view: View }) {
  const perspective = view.inspectionPreset === 'perspective';
  return (
    <>
      <header className="inspection-toolbar">
        <div className="inspection-topline">
          <div className="inspection-title">
            <span className="inspection-mark"><ScanLine aria-hidden="true" /></span>
            <div>
              <h2>Inspecionar</h2>
              <p title={view.model}>{view.model}</p>
            </div>
          </div>
          <div className="inspection-actions">
            <button type="button" data-pad data-default onClick={() => game.frameInspection()}>
              <Focus aria-hidden="true" /> Enquadrar modelo
            </button>
            {view.inspectionHasSelection && (
              <button type="button" data-pad onClick={() => game.frameInspection(true)}>
                <Focus aria-hidden="true" /> Enquadrar peça
              </button>
            )}
            <button type="button" className="inspection-back" data-pad onClick={() => game.leaveInspection()}>
              <ArrowLeft aria-hidden="true" /> {view.flying ? 'Voltar ao drone' : 'Voltar ao personagem'}
            </button>
          </div>
        </div>
        <div className="inspection-views" role="group" aria-label="Vistas técnicas">
          <span className="micro" aria-hidden="true">Vistas</span>
          {presets.map((preset) => (
            <button
              key={preset}
              type="button"
              data-pad
              aria-pressed={view.inspectionPreset === preset}
              onClick={() => game.setInspectionPreset(preset)}
            >
              {inspectionPresets[preset].label}
            </button>
          ))}
        </div>
      </header>
      <footer className="inspection-help">
        <span className="inspection-projection">{perspective ? 'Perspectiva' : 'Ortográfica'}</span>
        <span className="inspection-mouse">
          {perspective ? 'Arraste para orbitar · Botão direito para mover' : 'Arraste para mover'}
          {' · Roda para zoom'}
        </span>
        <span className="inspection-touch">
          {perspective ? 'Um dedo orbita · Dois dedos movem ou aproximam' : 'Arraste para mover · Pinça para zoom'}
        </span>
        <span className="inspection-escape"><kbd>Esc</kbd> Voltar</span>
      </footer>
    </>
  );
}
