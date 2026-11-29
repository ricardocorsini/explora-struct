import { Trash2 } from 'lucide-react';
import type { Game } from './game/game';
import { formatMeasuredLength, measurementUnits, snapLabels, type MeasurementView } from './game/inspection-measure';

export function MeasurementPanel({ game, state }: { game: Game; state: MeasurementView }) {
  const { active, step, unit, snap, results } = state;
  return (
    <aside className="inspection-measure-panel" aria-label="Medição" id="inspection-measure-panel">
      <header className="measure-heading">
        <h3>Medição</h3>
        <div className="measure-units" role="group" aria-label="Unidade da medida">
          {measurementUnits.map((value) => (
            <button type="button" key={value} data-pad aria-pressed={unit === value}
              onClick={() => game.setInspectionMeasureUnit(value)}>{value}</button>
          ))}
        </div>
      </header>
      <p className="measure-instruction" role="status">
        {active ? step === 1 ? 'Marque o primeiro ponto.' : 'Marque o segundo ponto.' : 'Ative Medir para marcar mais pontos.'}
        {active && snap && <span className="measure-snap-reading" data-kind={snap}>{snapLabels[snap]}</span>}
      </p>
      {results.map(({ id, distance, horizontal, rise }) => (
        <article key={id} className="measure-result" aria-label={'Medida ' + id}>
          <div className="measure-result-heading">
            <strong>Medida {id}</strong>
            <button type="button" data-pad aria-label={'Remover medida ' + id} onClick={() => game.removeInspectionMeasure(id)}>
              <Trash2 aria-hidden="true" />
            </button>
          </div>
          <dl className="measure-values">
            <div><dt>Distância 3D</dt><dd>{formatMeasuredLength(distance, unit)}</dd></div>
            <div><dt>Distância horizontal</dt><dd>{formatMeasuredLength(horizontal, unit)}</dd></div>
            <div><dt>Desnível</dt><dd>{formatMeasuredLength(rise, unit, true)}</dd></div>
          </dl>
        </article>
      ))}
    </aside>
  );
}
