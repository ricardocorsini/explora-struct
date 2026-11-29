import { useMemo } from 'react';
import { ArrowLeft, Bookmark, BoxSelect, ChevronLeft, ChevronRight, Crosshair, Eye, EyeOff, Focus, FolderOpen, Layers, LoaderCircle, Map, MapPin, Ruler, ScanLine, X } from 'lucide-react';
import { IfcBrowser } from './IfcBrowser';
import { MeasurementPanel } from './MeasurementPanel';
import { Minimap } from './Minimap';
import { SavedViewsPanel } from './SavedViewsPanel';
import type { Game } from './game/game';
import { inspectionPresets, type InspectionPreset } from './game/inspection-camera';
import { sectionAxisLabels, sectionSteps, type SectionAxis } from './game/inspection-section';
import { categoryLabel, ifcCategories, ifcFilterActive, unassigned } from './game/ifc-tree';
import { ifcStyleColor, inspectionOpacity, inspectionStyles, type InspectionStyle } from './game/inspection-styles';
import type { InspectionPieceView, View } from './game/types';

const presets = Object.keys(inspectionPresets) as InspectionPreset[];
const missing = 'Não informado';
const cutAxes = Object.keys(sectionAxisLabels) as SectionAxis[];
const cutNudge = 25;
const metres = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 3 });
const styles = Object.keys(inspectionStyles) as InspectionStyle[];

function StyleControls({ game, view }: { game: Game; view: View }) {
  const style = view.inspectionStyle;
  const index = view.inspectionIfc;
  const { floor, category } = view.inspectionIfcFilters;
  const colors = useMemo(() => index && style === 'ifc'
    ? category ? [category] : ifcCategories(index, floor)
    : [], [index, style, category, floor]);
  return (
    <div className="inspection-style" role="group" aria-label="Estilos de visualização">
      <span className="micro" aria-hidden="true">Visual</span>
      {styles.map((key) => (
        <button type="button" key={key} data-pad aria-pressed={style === key}
          title={key === 'ifc' && !index ? 'Disponível apenas em modelos IFC' : undefined}
          disabled={!!view.busy || (key === 'ifc' && !index)}
          onClick={() => game.setInspectionStyle(key)}>
          {inspectionStyles[key]}
        </button>
      ))}
      {style === 'transparent' && (
        <div className="inspection-opacity">
          <label htmlFor="inspection-opacity">Opacidade do modelo</label>
          <input id="inspection-opacity" type="range" min={inspectionOpacity.min} max={inspectionOpacity.max}
            value={view.inspectionOpacity} aria-valuetext={view.inspectionOpacity + '%'} disabled={!!view.busy}
            onChange={({ currentTarget }) => game.setInspectionOpacity(currentTarget.valueAsNumber)} />
          <output htmlFor="inspection-opacity">{view.inspectionOpacity}%</output>
        </div>
      )}
      {style === 'ifc' && colors.length > 0 && (
        <details className="inspection-style-legend">
          <summary>Legenda IFC</summary>
          <ul aria-label="Cores das classes IFC">
            {colors.map((key) => (
              <li key={key}>
                <i aria-hidden="true" style={{ backgroundColor: ifcStyleColor(key) }} /> {categoryLabel(key)}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

function SectionControls({ game, view }: { game: Game; view: View }) {
  const cut = view.inspectionSection;
  const axis = cut?.axis.toUpperCase() ?? '';
  const side = cut && (cut.axis === 'y' ? (cut.inverted ? 'Acima' : 'Abaixo') :
    axis + (cut.inverted ? ' maior' : ' menor'));
  const reading = cut ? axis + ' = ' + metres.format(cut.position) + ' m · ' + side : undefined;
  return (
    <div className="inspection-cut" role="group" aria-label="Plano de corte">
      <span className="micro" aria-hidden="true">Corte</span>
      {cutAxes.map((key) => (
        <button type="button" key={key} data-pad disabled={!view.inspectionSectionAxes.includes(key)}
          aria-pressed={cut?.axis === key} onClick={() => game.setInspectionSection(key)}>
          {sectionAxisLabels[key]}
        </button>
      ))}
      {cut && (
        <>
          <div className="inspection-cut-position">
            <label htmlFor="inspection-cut-slider">Posição do corte</label>
            <div className="inspection-cut-track">
              <button type="button" data-pad disabled={cut.step === 0} aria-label="Recuar plano de corte"
                onClick={() => game.moveInspectionSection(cut.step - cutNudge)}>
                <ChevronLeft aria-hidden="true" />
              </button>
              <input id="inspection-cut-slider" type="range" min={0} max={sectionSteps} step={1}
                value={cut.step} aria-valuetext={reading}
                onChange={(event) => game.moveInspectionSection(event.currentTarget.valueAsNumber)} />
              <button type="button" data-pad disabled={cut.step === sectionSteps} aria-label="Avançar plano de corte"
                onClick={() => game.moveInspectionSection(cut.step + cutNudge)}>
                <ChevronRight aria-hidden="true" />
              </button>
            </div>
            <output htmlFor="inspection-cut-slider">{reading}</output>
          </div>
          <button type="button" data-pad onClick={() => game.invertInspectionSection()}>Inverter lado</button>
          <button type="button" data-pad onClick={() => game.clearInspectionSection()}>Desativar corte</button>
        </>
      )}
    </div>
  );
}

function PieceCard({ piece, game, isolated }: { piece: InspectionPieceView; game: Game; isolated: boolean }) {
  const details = piece.format === 'IFC' && piece.status === 'ready' ? piece.details : null;
  const name = piece.format === 'GLB' ? piece.name ?? 'Malha sem nome' : details?.name ?? 'Elemento #' + piece.expressId;
  return (
    <aside className="inspection-piece" aria-label="Ficha da peça">
      <div className="piece-heading">
        <div>
          <span className="micro">{piece.format} · Peça selecionada</span>
          <h3>{name}</h3>
        </div>
        <button type="button" data-pad aria-label="Limpar seleção" title="Limpar seleção (Esc)"
          onClick={() => game.clearInspectionSelection()}>
          <X aria-hidden="true" />
        </button>
      </div>
      <div className="piece-actions" role="group" aria-label="Visibilidade da peça">
        <button type="button" data-pad onClick={() => game.hideInspectionPiece()}>
          <EyeOff aria-hidden="true" /> Ocultar peça
        </button>
        <button type="button" data-pad disabled={isolated} onClick={() => game.isolateInspectionPiece()}>
          <BoxSelect aria-hidden="true" /> Isolar peça
        </button>
      </div>
      {piece.format === 'GLB' ? (
        <dl className="piece-fields">
          <div><dt>Nome</dt><dd>{piece.name ?? missing}</dd></div>
          {piece.instanceId !== undefined && <div><dt>Instância</dt><dd>{piece.instanceId + 1}</dd></div>}
        </dl>
      ) : (
        <>
          <dl className="piece-fields">
            <div><dt>Express ID</dt><dd>#{piece.expressId}</dd></div>
            {details && (
              <>
                <div><dt>Nome</dt><dd>{details.name ?? missing}</dd></div>
                <div><dt>Classe</dt><dd>{details.ifcClass ?? missing}</dd></div>
                <div><dt>Tipo</dt><dd>{details.elementType ?? missing}</dd></div>
                <div><dt>Pavimento</dt><dd>{details.storey ?? unassigned}</dd></div>
                <div><dt>GlobalId</dt><dd className="piece-guid">{details.globalId ?? missing}</dd></div>
              </>
            )}
          </dl>
          {piece.status === 'loading' && <p className="piece-note" role="status">Carregando dados IFC…</p>}
          {piece.status === 'unavailable' && (
            <p className="piece-note" role="status">Não foi possível consultar a ficha. O destaque continua disponível.</p>
          )}
          {details && (
            <section className="piece-properties" aria-label="Propriedades e quantidades">
              <h4>Propriedades e quantidades</h4>
              {details.groups.length === 0 && <p className="piece-note">Nenhum conjunto de propriedades informado.</p>}
              {details.groups.map((group, i) => (
                <details key={i} open={i === 0}>
                  <summary>{group.name}</summary>
                  <dl className="piece-fields">
                    {group.fields.map((field, j) => (
                      <div key={j}><dt>{field.name}</dt><dd>{field.value}</dd></div>
                    ))}
                  </dl>
                </details>
              ))}
            </section>
          )}
        </>
      )}
    </aside>
  );
}

export function InspectionPanel({ game, view, onPick }: { game: Game; view: View; onPick: () => void }) {
  const perspective = view.inspectionPreset === 'perspective';
  const direct = view.inspectionEntry === 'model';
  const ifcIndex = view.inspectionIfcOpen ? view.inspectionIfc : null;
  const measure = view.inspectionMeasure;
  const showMeasure = measure.active || measure.results.length > 0;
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
            <button type="button" data-pad aria-expanded={view.inspectionViews.open} disabled={!!view.busy}
              aria-controls={view.inspectionViews.open ? 'inspection-saved-views' : undefined}
              onClick={() => game.toggleInspectionViews()}>
              <Bookmark aria-hidden="true" /> Vistas salvas
            </button>
            <button type="button" data-pad aria-expanded={view.minimap.open} disabled={!!view.busy}
              aria-controls={view.minimap.open ? 'explora-minimap' : undefined}
              title="Minimapa (M)" onClick={() => game.toggleMinimap()}>
              <Map aria-hidden="true" /> Minimapa
            </button>
            <button type="button" data-pad aria-pressed={measure.active} disabled={!!view.busy}
              aria-controls={showMeasure ? 'inspection-measure-panel' : undefined}
              onClick={() => game.toggleInspectionMeasure()}>
              <Ruler aria-hidden="true" /> Medir
            </button>
            {view.inspectionIfc && (
              <button type="button" data-pad disabled={!!view.busy}
                aria-expanded={view.inspectionIfcOpen}
                aria-controls={ifcIndex ? 'inspection-ifc-browser' : undefined}
                onClick={() => game.toggleInspectionIfc()}>
                <Layers aria-hidden="true" /> Pavimentos IFC{ifcFilterActive(view.inspectionIfcFilters) && ' · filtros ativos'}
              </button>
            )}
            <button type="button" data-pad data-default onClick={() => game.frameInspection()}>
              <Focus aria-hidden="true" /> Enquadrar modelo
            </button>
            {view.inspectionPiece && (
              <button type="button" data-pad onClick={() => game.frameInspection(true)}>
                <Focus aria-hidden="true" /> Enquadrar peça
              </button>
            )}
            {view.inspectionVisibility !== 'all' && (
              <button type="button" data-pad onClick={() => game.restoreInspectionVisibility()}>
                <Eye aria-hidden="true" /> Restaurar visibilidade
              </button>
            )}
            <button type="button" className="inspection-back" data-pad disabled={!!view.busy}
              onClick={() => game.leaveInspection()}>
              <ArrowLeft aria-hidden="true" /> {direct ? 'Voltar ao menu' : view.flying ? 'Voltar ao drone' : 'Voltar ao personagem'}
            </button>
          </div>
        </div>
        {direct && (
          <div className="inspection-entry-actions" role="group" aria-label="Explorar ou trocar o modelo">
            <button type="button" data-pad disabled={!!view.busy} onClick={() => void game.play('tour')}>
              <MapPin aria-hidden="true" /> Passeio a pé
            </button>
            <button type="button" data-pad disabled={!!view.busy || (view.gameReady && !view.total)}
              onClick={() => void game.play('game')}>
              <Crosshair aria-hidden="true" /> Desafio
            </button>
            {!view.original && (
              <button type="button" data-pad disabled={!!view.busy} onClick={() => game.adjustInspectionUnit()}>
                <Ruler aria-hidden="true" /> Ajustar unidade
              </button>
            )}
            <button type="button" data-pad disabled={!!view.busy} onClick={onPick}>
              <FolderOpen aria-hidden="true" /> Abrir outro modelo
            </button>
          </div>
        )}
        {view.busy && (
          <p className="inspection-preparing" role="status">
            <LoaderCircle aria-hidden="true" /> {view.busy}
          </p>
        )}
        {view.error && (
          <div className="inspection-error" role="alert">
            <span>{view.error}</span>
            <button type="button" data-pad aria-label="Fechar aviso" onClick={() => game.clearError()}>
              <X aria-hidden="true" />
            </button>
          </div>
        )}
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
          <span className="inspection-visibility-status" role="status">
            {view.inspectionVisibility === 'isolated' ? 'Isolamento ativo' :
              view.inspectionVisibility === 'hidden' ? 'Há peças ocultas' : ''}
          </span>
        </div>
        <StyleControls game={game} view={view} />
        <SectionControls game={game} view={view} />
      </header>
      {(ifcIndex || view.inspectionPiece || showMeasure || view.minimap.open || view.inspectionViews.open) && (
        <div className="inspection-sidebar">
          {view.inspectionViews.open && <SavedViewsPanel game={game} view={view.inspectionViews} disabled={!!view.busy} />}
          {view.minimap.open && <Minimap game={game} view={view.minimap} inspect disabled={!!view.busy} />}
          {showMeasure && <MeasurementPanel game={game} state={measure} />}
          {ifcIndex && <IfcBrowser game={game} view={view} index={ifcIndex} />}
          {view.inspectionPiece && (
            <PieceCard
              key={view.inspectionPiece.format === 'IFC' ? view.inspectionPiece.expressId : 'GLB'}
              piece={view.inspectionPiece}
              game={game}
              isolated={view.inspectionVisibility === 'isolated'}
            />
          )}
        </div>
      )}
      <footer className="inspection-help">
        <span className="inspection-projection">{perspective ? 'Perspectiva' : 'Ortográfica'}</span>
        <span className="inspection-mouse">
          {measure.active ? 'Clique para marcar · Arraste para mudar a vista' :
            perspective ? 'Clique para selecionar · Arraste para orbitar · Botão direito para mover' : 'Clique para selecionar · Arraste para mover'}
          {' · Roda para zoom'}
        </span>
        <span className="inspection-touch">
          {measure.active ? 'Toque para marcar · Arraste para mudar a vista · Pinça para zoom' :
            perspective ? 'Toque para selecionar · Arraste para orbitar · Pinça para zoom' : 'Toque para selecionar · Arraste para mover · Pinça para zoom'}
        </span>
        <span className="inspection-escape"><kbd>Esc</kbd> {view.inspectionViews.picking ? 'Cancelar ponto' : measure.active
          ? measure.step === 2 ? 'Cancelar marcação' : 'Sair da medição'
          : view.minimap.open ? 'Recolher minimapa' : view.inspectionPiece ? 'Limpar seleção' : 'Voltar'}</span>
      </footer>
    </>
  );
}
