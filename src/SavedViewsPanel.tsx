import { useState } from 'react';
import { BookmarkPlus, LocateFixed, Pencil, Trash2 } from 'lucide-react';
import type { Game } from './game/game';
import { noteTextLimit, viewNameLimit, type InspectionViewsState } from './game/inspection-views';

const metres = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 3 });
const axis = ['X', 'Y', 'Z'];

export function SavedViewsPanel({ game, view, disabled }: { game: Game; view: InspectionViewsState; disabled: boolean }) {
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState('');
  const [note, setNote] = useState('');
  const [rename, setRename] = useState<{ id: string; name: string } | null>(null);
  const selected = view.items.find((item) => item.id === view.active);
  const anchor = view.draftPoint ?? view.selection;
  const closeDraft = () => {
    setCreating(false);
    setName('');
    setNote('');
    game.clearInspectionNotePoint();
  };
  return (
    <aside className="inspection-views-panel" id="inspection-saved-views" aria-label="Vistas salvas">
      <header className="saved-views-heading">
        <h3>Vistas salvas</h3>
        <button type="button" data-pad disabled={disabled} aria-expanded={creating}
          onClick={() => { if (creating) closeDraft(); else { setCreating(true); setRename(null); } }}>
          <BookmarkPlus aria-hidden="true" /> Nova vista
        </button>
      </header>
      {creating && (
        <form className="saved-views-form" onSubmit={(e) => {
          e.preventDefault();
          if (game.saveInspectionView(name, note)) {
            setName('');
            setNote('');
            setCreating(false);
          }
        }}>
          <label>Nome da vista
            <input required maxLength={viewNameLimit} value={name} disabled={disabled}
              onChange={(e) => setName(e.currentTarget.value)} />
          </label>
          <label>Apontamento opcional
            <textarea rows={3} maxLength={noteTextLimit} value={note} disabled={disabled}
              onChange={(e) => setNote(e.currentTarget.value)} />
          </label>
          <div className="saved-view-note-controls">
            <button type="button" data-pad disabled={disabled} aria-pressed={view.picking}
              onClick={() => game.toggleInspectionNotePoint()}><LocateFixed aria-hidden="true" /> Marcar ponto 3D</button>
            {view.draftPoint && <button type="button" data-pad disabled={disabled}
              onClick={() => game.clearInspectionNotePoint()}>Limpar ponto</button>}
          </div>
          <p className="saved-view-hint" role="status">
            {view.picking ? 'Clique em uma superfície visível no modelo.' : anchor?.kind === 'ifc'
              ? 'Apontamento vinculado à peça IFC pelo GlobalId.'
              : anchor ? 'Ponto 3D marcado.' : 'Selecione uma peça ou marque um ponto para incluir um apontamento.'}
          </p>
          <button type="submit" className="saved-view-primary" data-pad disabled={disabled || view.picking}>Salvar vista</button>
        </form>
      )}
      {view.error && <p className="saved-view-message" role="alert">{view.error}</p>}
      {view.notice && <p className="saved-view-hint" role="status">{view.notice}</p>}
      {!view.items.length && <p className="saved-view-hint">Nenhuma vista salva para este conteúdo e escala.</p>}
      {view.items.length > 0 && (
        <ul className="saved-view-list" aria-label="Lista de vistas">
          {view.items.map((item) => (
            <li key={item.id}>
              {rename?.id === item.id ? (
                <form className="saved-views-form saved-view-rename" onSubmit={(e) => {
                  e.preventDefault();
                  if (game.renameInspectionView(item.id, rename.name)) setRename(null);
                }}>
                  <label>Novo nome da vista
                    <input required maxLength={viewNameLimit} disabled={disabled} value={rename.name}
                      onChange={(e) => setRename({ id: item.id, name: e.currentTarget.value })} />
                  </label>
                  <div className="saved-view-note-controls">
                    <button type="submit" data-pad disabled={disabled}>Confirmar nome</button>
                    <button type="button" data-pad onClick={() => setRename(null)}>Cancelar</button>
                  </div>
                </form>
              ) : (
                <div className="saved-view-row">
                  <button className="saved-view-restore" type="button" data-pad aria-pressed={item.id === view.active}
                    aria-label={'Restaurar vista ' + item.name} disabled={disabled}
                    onClick={() => game.restoreInspectionView(item.id)}>{item.name}</button>
                  <button type="button" data-pad aria-label={'Renomear vista ' + item.name} disabled={disabled}
                    onClick={() => setRename({ id: item.id, name: item.name })}><Pencil aria-hidden="true" /></button>
                  <button type="button" data-pad aria-label={'Excluir vista ' + item.name} disabled={disabled}
                    onClick={() => game.removeInspectionView(item.id)}><Trash2 aria-hidden="true" /></button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {selected?.note && (
        <section className="saved-view-note" aria-label="Apontamento da vista">
          <strong>Apontamento</strong>
          <p>{selected.note.text}</p>
          {selected.note.anchor.kind === 'ifc' ? (
            <>
              <span>GlobalId <code>{selected.note.anchor.globalId}</code></span>
              <button type="button" data-pad disabled={disabled} onClick={() => game.selectInspectionNotePiece()}>
                <LocateFixed aria-hidden="true" /> Selecionar peça anotada
              </button>
            </>
          ) : (
            <span>Ponto 3D · {selected.note.anchor.point.map((n, i) => axis[i] + ' ' + metres.format(n) + ' m').join(' · ')}</span>
          )}
        </section>
      )}
    </aside>
  );
}
