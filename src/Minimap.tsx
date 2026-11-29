import { memo, useEffect, useRef } from 'react';
import { Focus, MapPin } from 'lucide-react';
import type { Game } from './game/game';
import { mapPixel, mapWorld, minimapSize, type MinimapLayer, type MinimapState } from './game/minimap';

const { width, height } = minimapSize;
const metres = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const length = (value: number) => metres.format(value) + ' m';

const PlanDrawing = memo(function PlanDrawing({ layer }: { layer: MinimapLayer }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const ctx = ref.current?.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, width, height);
    ctx.drawImage(layer.drawing, 0, 0);
  }, [layer]);
  return <canvas ref={ref} width={width} height={height} aria-hidden="true" />;
});

export function Minimap({ game, view, inspect, disabled }: {
  game: Game; view: MinimapState; inspect: boolean; disabled: boolean;
}) {
  if (!view.open) return null;
  const { data, track, target } = view;
  const layer = data?.layers.find((item) => item.key === view.layer);
  const point = track && data ? mapPixel(track, data.projection) : null;
  const selected = target && data ? mapPixel(target, data.projection) : null;
  const canMark = !disabled && !!data;
  const place = (x: number, y: number) => {
    if (data) game.markMinimapPoint(mapWorld(x, y, data.projection));
  };
  return (
    <section id="explora-minimap" className={'minimap-widget' + (!inspect ? ' minimap-game' : '') +
      (track?.kind === 'drone' ? ' minimap-in-flight' : '')} aria-label="Minimapa">
      <header className="minimap-heading">
        <span className="micro">Minimapa</span>
        <h3>{layer?.title ?? 'Planta do modelo'}</h3>
      </header>
      {view.busy && <p className="minimap-reading" role="status">Desenhando a planta…</p>}
      {view.error && <p className="minimap-reading" role="alert">{view.error}</p>}
      {data && layer && (
        <>
          {inspect && data.layers.length > 1 && (
            <label className="minimap-level">
              <span>Pavimento no mapa</span>
              <select aria-label="Pavimento do minimapa" disabled={disabled} value={view.layer}
                onChange={({ currentTarget }) =>
                  game.selectMinimapLayer(currentTarget.value === 'all' ? 'all' : Number(currentTarget.value))}>
                {data.layers.map(({ key, title }) => <option key={key} value={key}>{title}</option>)}
              </select>
            </label>
          )}
          <div className="minimap-plan">
            <PlanDrawing layer={layer} />
            <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label={'Vista superior de ' + layer.title}>
              <g className="minimap-axis" transform={`translate(${width - 19} 16)`}>
                <path d="M0 -7 L4 1 H-4 Z" />
                <text y="12" textAnchor="middle">−Z</text>
              </g>
              {point && track && (
                <g className={`minimap-track ${track.kind}${track.layer !== layer.key && layer.key !== 'all' ? ' other-floor' : ''}`}
                  data-x={track.x} data-z={track.z} data-bearing={track.bearing}
                  transform={`translate(${Math.max(9, Math.min(width - 9, point.x))} ${Math.max(9, Math.min(height - 9, point.y))}) rotate(${track.bearing})`}>
                  <title>{track.kind === 'drone' ? 'Drone' : 'Piloto'}</title>
                  <circle r="8.3" />
                  <path d="M0 -6.7 L4.4 4.9 L0 2.9 L-4.4 4.9 Z" />
                </g>
              )}
              {selected && (
                <g className="minimap-target" transform={`translate(${selected.x} ${selected.y})`}>
                  <circle r="6.5" /><path d="M-9 0H9M0-9V9" />
                </g>
              )}
            </svg>
            {inspect && (
              <button type="button" className="minimap-pick" data-pad disabled={!canMark}
                aria-label="Marcar ponto de partida na planta"
                title="Clique na planta ou use as setas com o mapa em foco"
                onClick={(event) => {
                  const rect = event.currentTarget.getBoundingClientRect();
                  if (event.detail === 0 || !rect.width || !rect.height) {
                    if (!selected) place(width / 2, height / 2);
                    return;
                  }
                  place((event.clientX - rect.left) * width / rect.width,
                    (event.clientY - rect.top) * height / rect.height);
                }}
                onKeyDown={(event) => {
                  const dx = Number(event.key === 'ArrowRight') - Number(event.key === 'ArrowLeft');
                  const dy = Number(event.key === 'ArrowDown') - Number(event.key === 'ArrowUp');
                  if (!dx && !dy) return;
                  event.preventDefault();
                  event.stopPropagation();
                  place(Math.max(0, Math.min(width, (selected?.x ?? width / 2) + 4 * dx)),
                    Math.max(0, Math.min(height, (selected?.y ?? height / 2) + 4 * dy)));
                }} />
            )}
          </div>
          <div className="minimap-reading">
            {layer.key === 'all' ? <span>Altura do modelo <b>{length(data.height)}</b></span>
              : <span>Cota do piso <b>{length(layer.elevation - data.minY)}</b></span>}
            {track && <span>{track.kind === 'drone' ? 'Drone' : 'Piloto'} <b>{length(track.y - data.minY)}</b></span>}
          </div>
          {inspect && (
            <div className="minimap-actions">
              <button type="button" data-pad disabled={disabled} onClick={() => game.frameMinimapLayer()}>
                <Focus aria-hidden="true" /> Enquadrar no visualizador
              </button>
              <button type="button" data-pad disabled={!target || disabled} onClick={() => game.startMinimapWalk()}>
                <MapPin aria-hidden="true" /> Começar passeio aqui
              </button>
              <span className="minimap-guide">{target ? 'Ponto marcado. O piso será validado ao iniciar.'
                : 'Marque um ponto na planta para iniciar o Passeio.'}</span>
            </div>
          )}
        </>
      )}
    </section>
  );
}
