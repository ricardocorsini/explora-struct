import { useMemo, useState, type ReactNode } from 'react';
import { ChevronRight, Footprints } from 'lucide-react';
import type { Game } from './game/game';
import {
  allIfc, categoryLabel, elementLabel, ifcCategories, ifcFilterActive, ifcHierarchy, orderedStoreys, unassigned,
} from './game/ifc-tree';
import type { View } from './game/types';
import type { IfcSpatialElement, IfcSpatialIndex } from './import/ifc-data';

const pageSize = 20;

function Branch({ label, count, expanded, children }: {
  label: string; count: number; expanded: boolean; children: ReactNode;
}) {
  const [open, setOpen] = useState(expanded);
  return (
    <li className="ifc-branch">
      <button type="button" data-pad className="ifc-branch-button" aria-expanded={open}
        onClick={() => setOpen(!open)}>
        <ChevronRight aria-hidden="true" /> <span>{label}</span> <small>{count}</small>
      </button>
      {open && children}
    </li>
  );
}

function Elements({ elements, selected, busy, game }: {
  elements: IfcSpatialElement[]; selected: number | null; busy: boolean; game: Game;
}) {
  const [limit, setLimit] = useState(pageSize);
  return (
    <ul className="ifc-elements">
      {elements.slice(0, limit).map((element) => (
        <li key={element.expressId}>
          <button type="button" data-pad disabled={busy} aria-pressed={selected === element.expressId}
            onClick={() => game.selectInspectionIfc(element.expressId)}>
            <span>{elementLabel(element)}</span> <small>#{element.expressId}</small>
          </button>
        </li>
      ))}
      {elements.length > limit && (
        <li><button type="button" data-pad onClick={() => setLimit(limit + pageSize)}>Mostrar mais peças</button></li>
      )}
    </ul>
  );
}

export function IfcBrowser({ game, view, index }: { game: Game; view: View; index: IfcSpatialIndex }) {
  const [query, setQuery] = useState('');
  const filters = view.inspectionIfcFilters;
  const storeys = useMemo(() => orderedStoreys(index), [index]);
  const categories = useMemo(() => ifcCategories(index, filters.floor), [index, filters.floor]);
  const hierarchy = useMemo(() => new Map(ifcHierarchy(index, filters, query).map((floor) => [floor.storeyId, floor])),
    [index, filters, query]);
  const labels = useMemo(() => {
    const counts = new Map<string, number>();
    for (const { name } of storeys) counts.set(name, (counts.get(name) ?? 0) + 1);
    return storeys.map(({ expressId, name }) => ({
      id: expressId,
      label: counts.get(name) === 1 ? name : name + ' · #' + expressId,
    }));
  }, [storeys]);
  const floors = [...labels, { id: null, label: unassigned }].filter(({ id }) => hierarchy.has(id));
  const searching = !!query.trim();
  const filtered = ifcFilterActive(filters);
  const selected = view.inspectionPiece?.format === 'IFC' ? view.inspectionPiece.expressId : null;
  return (
    <aside id="inspection-ifc-browser" className="ifc-browser" aria-label="Pavimentos e categorias IFC">
      <h3>Pavimentos IFC</h3>
      <div className="ifc-filter-controls">
        <div>
          <label htmlFor="inspection-ifc-floor">Pavimento IFC</label>
          <select id="inspection-ifc-floor" value={filters.floor} disabled={!!view.busy} onChange={({ currentTarget }) => {
            const value = currentTarget.value;
            game.filterInspectionIfc({
              floor: value === 'all' || value === 'unassigned' ? value : Number(value), category: null,
            });
          }}>
            <option value="all">Todos os pavimentos</option>
            {labels.map(({ id, label }) => <option key={id} value={id}>{label}</option>)}
            <option value="unassigned">{unassigned}</option>
          </select>
        </div>
        <div>
          <label htmlFor="inspection-ifc-category">Categoria IFC</label>
          <select id="inspection-ifc-category" value={filters.category ?? ''} disabled={!!view.busy}
            onChange={({ currentTarget }) =>
              game.filterInspectionIfc({ ...filters, category: currentTarget.value || null })}>
            <option value="">Todas as categorias</option>
            {categories.map((key) => <option key={key} value={key}>{categoryLabel(key)}</option>)}
          </select>
        </div>
        <div>
          <label htmlFor="inspection-ifc-search">Buscar peça por nome ou GlobalId</label>
          <input id="inspection-ifc-search" type="search" value={query}
            onChange={({ currentTarget }) => setQuery(currentTarget.value)}
            placeholder="Nome, GlobalId ou #ID" />
        </div>
      </div>
      {filtered && (
        <div className="ifc-filter-actions">
          <button type="button" data-pad disabled={!!view.busy} onClick={() => game.filterInspectionIfc(allIfc)}>
            Limpar filtros IFC
          </button>
          {typeof filters.floor === 'number' && (
            <button type="button" data-pad disabled={!!view.busy}
              onClick={() => void game.playFromInspectionStorey()}>
              <Footprints aria-hidden="true" /> Começar passeio neste pavimento
            </button>
          )}
        </div>
      )}
      {view.inspectionIfcNotice && <p className="piece-note" role="status">{view.inspectionIfcNotice}</p>}
      {floors.length === 0 && (
        <p className="piece-note" role="status">
          {searching ? 'Nenhuma peça encontrada nos filtros atuais.' : 'Nenhuma peça neste recorte do IFC.'}
        </p>
      )}
      <ul className="ifc-hierarchy" key={[filters.floor, filters.category, searching].join(':')}>
        {floors.map(({ id, label }) => {
          const groups = hierarchy.get(id)!.categories;
          return (
            <Branch key={id ?? 'unassigned'} label={label}
              count={groups.reduce((total, group) => total + group.elements.length, 0)}
              expanded={searching || filtered || floors.length === 1}>
              <ul>
                {groups.map(({ category, elements }) => (
                  <Branch key={category} label={categoryLabel(category)} count={elements.length}
                    expanded={searching || groups.length === 1}>
                    <Elements elements={elements} selected={selected} busy={!!view.busy} game={game} />
                  </Branch>
                ))}
              </ul>
            </Branch>
          );
        })}
      </ul>
    </aside>
  );
}
