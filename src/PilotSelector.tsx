import { useCallback, useRef } from 'react';
import { ArrowLeft, Check, ChevronRight, HardHat, Orbit, RotateCw } from 'lucide-react';
import type { Game } from './game/game';
import { pilots, type PilotId } from './game/pilots';

const options: PilotId[] = ['explorer', 'inspector'];
export function PilotSelector({ game, selected }: { game: Game; selected: PilotId }) {
  const drag = useRef<{ id: number; x: number } | null>(null);
  const bindPane = useCallback(
    (node: HTMLDivElement | null) => {
      game.pilotPane = node;
    },
    [game],
  );
  return (
    <section className="pilot-room" aria-labelledby="pilots-title">
      <div className="pilot-controls">
        <button className="pilot-back" data-pad data-back onClick={() => game.closePilots(false)}>
          <ArrowLeft /> Voltar
        </button>
        <div className="pilot-choices">
          <h2 id="pilots-title">Personagens</h2>
          <div role="group" aria-label="Escolher personagem">
            {options.map((id) => {
              const Icon = id === 'explorer' ? Orbit : HardHat;
              return (
                <button
                  key={id}
                  className={'pilot-option ' + id}
                  data-pad
                  data-default={id === selected ? true : undefined}
                  aria-pressed={id === selected}
                  onClick={() => game.previewPilot(id)}
                >
                  <span className="pilot-symbol">
                    <Icon />
                  </span>
                  <span className="pilot-option-name">
                    <strong>{pilots[id].name}</strong>
                    <small>{pilots[id].suit}</small>
                  </span>
                  {id === selected && <Check className="pilot-check" />}
                </button>
              );
            })}
          </div>
          <button className="primary pilot-confirm" data-pad onClick={() => game.closePilots(true)}>
            Usar personagem <ChevronRight className="right-icon" />
          </button>
        </div>
      </div>
      <div
        className="pilot-stage"
        ref={bindPane}
        role="group"
        aria-label={'Prévia 3D de ' + pilots[selected].name}
        onPointerDown={(e) => {
          if (e.button !== 0 || !e.isPrimary || (e.target as HTMLElement).closest('button')) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          drag.current = { id: e.pointerId, x: e.clientX };
        }}
        onPointerMove={(e) => {
          if (drag.current?.id !== e.pointerId) return;
          game.rotatePilot((e.clientX - drag.current.x) * 0.014);
          drag.current.x = e.clientX;
        }}
        onLostPointerCapture={() => {
          drag.current = null;
        }}
      >
        <button className="pilot-rotate" data-pad onClick={() => game.rotatePilot(Math.PI / 4)}>
          <RotateCw /> Girar modelo
        </button>
      </div>
    </section>
  );
}
