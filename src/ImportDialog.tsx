import {
  ArrowRight,
  Box,
  Check,
  FileUp,
  FolderOpen,
  LoaderCircle,
  Play,
  Ruler,
  ScanLine,
  X,
} from 'lucide-react';
import { MAX_DIAGONAL, metresPerUnit, type ImportInfo, type UnitChoice } from './import/units';
import type { ImportAction } from './game/types';
const manualUnits = [
  ['m', 'Metros'],
  ['cm', 'Centímetros'],
  ['mm', 'Milímetros'],
] as const;
const metres = new Intl.NumberFormat('pt-BR', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});
interface Props {
  info: ImportInfo;
  adjusting: boolean;
  busy: string;
  error: string;
  onCancel: () => void;
  onPick: () => void;
  onUnit: (unit: UnitChoice) => void;
  onUse: (action: ImportAction) => void;
}
export function ImportDialog({ info, adjusting, busy, error, onCancel, onPick, onUnit, onUse }: Props) {
  const factor = metresPerUnit(info.choice, info.declared);
  const size = info.dimensions && factor !== null ? info.dimensions.map((n) => n * factor) : null;
  const tooLarge = size && Math.hypot(...size) > MAX_DIAGONAL;
  const enabled = !!size && !busy && !tooLarge;
  return (
    <div className="overlay">
      <section
        className="dialog import-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="import-heading"
      >
        <button
          data-pad
          data-back
          className="close"
          onClick={onCancel}
          aria-label={adjusting ? 'Cancelar ajuste de unidade' : 'Cancelar importação'}
        >
          <X />
        </button>
        <div className="dialog-accent">
          <Ruler />
        </div>
        <h2 id="import-heading">{adjusting ? 'Ajustar unidade' : 'Importar modelo'}</h2>
        <div className="import-file">
          <Box />
          <div>
            <strong title={info.filename}>{info.filename}</strong>
            <small>{info.schema ?? info.format}</small>
          </div>
          <button
            data-pad
            className="file-pick"
            aria-label="Trocar arquivo"
            title="Trocar arquivo"
            onClick={onPick}
          >
            <FolderOpen />
          </button>
        </div>
        {info.dimensions && (
          <>
            <div className="unit-title">Unidade de comprimento</div>
            {info.format === 'IFC' && info.declared && (
              <button
                data-pad
                className="file-unit"
                aria-pressed={info.choice === 'file'}
                disabled={!!busy}
                onClick={() => onUnit('file')}
              >
                <span className="radio-dot" />
                <span>Usar unidade do IFC</span>
                <strong>{info.declared.label}</strong>
              </button>
            )}
            {info.format === 'IFC' && !info.declared && (
              <p className="missing-unit">
                Escolha a unidade usada nas coordenadas do IFC. O arquivo não informa uma unidade de
                comprimento reconhecida.
              </p>
            )}
            <div className="unit-grid" role="group" aria-label="Unidade das coordenadas">
              {manualUnits.map(([key, name]) => (
                <button
                  data-pad
                  key={key}
                  aria-label={name + ' (' + key + ')'}
                  aria-pressed={info.choice === key}
                  disabled={!!busy}
                  onClick={() => onUnit(key)}
                >
                  <b>{key}</b>
                  <small>{name}</small>
                  {info.choice === key && <Check />}
                </button>
              ))}
            </div>
            <div className="dimensions" aria-live="polite" aria-label="Dimensões em metros">
              {['Largura', 'Profundidade', 'Altura'].map((label, i) => (
                <div key={label}>
                  <small>{label}</small>
                  <strong>{size ? metres.format(size[i]) + ' m' : '—'}</strong>
                </div>
              ))}
            </div>
          </>
        )}
        {busy && (
          <div className="import-busy" role="status">
            <LoaderCircle />
            {busy}
          </div>
        )}
        {(error || tooLarge) && (
          <p className="import-error" role="alert">
            {error || 'A diagonal excede 2,5 km. Confira a unidade ou escolha um trecho menor.'}
          </p>
        )}
        <div className="import-actions">
          {info.dimensions ? (
            <>
              <button
                data-pad
                data-default={enabled ? true : undefined}
                className="primary"
                disabled={!enabled}
                onClick={() => onUse('inspect')}
              >
                <ScanLine />
                {adjusting ? 'Aplicar unidade' : 'Abrir para inspeção'}
                <ArrowRight className="right-icon" />
              </button>
              {!adjusting && (
                <div className="import-alternatives">
                  <button data-pad className="secondary" disabled={!enabled} onClick={() => onUse('play')}>
                    <Play /> Importar e jogar
                  </button>
                  <button data-pad className="secondary" disabled={!enabled} onClick={() => onUse('menu')}>
                    <FileUp /> Abrir no menu
                  </button>
                </div>
              )}
            </>
          ) : (
            !busy && (
              <button data-pad data-default className="primary" onClick={onPick}>
                <FolderOpen />
                Escolher outro arquivo
              </button>
            )
          )}
        </div>
      </section>
    </div>
  );
}
