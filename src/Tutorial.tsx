import { ArrowLeft, ArrowRight, ChevronRight, Flag, Pause, Play, RotateCcw, SkipForward } from 'lucide-react';
import { tutorialSteps, type TutorialStep } from './game/tutorial';

export function TutorialHud({ step, pad, climbing, locked, onPause }: {
  step: TutorialStep;
  pad: boolean;
  climbing: boolean;
  locked: boolean;
  onPause: () => void;
}) {
  const movement = pad ? 'Analógico esquerdo' : 'W';
  const jump = pad ? '✕ / A' : 'Espaço';
  const drone = pad ? '△ / Y' : 'V';
  const instructions = {
    jump: ['Cruze o vão', <>Avance com <kbd>{movement}</kbd> e segure <kbd>{jump}</kbd> para saltar até a plataforma marcada.</>],
    grab: ['Agarre a borda', <>Segure <kbd>{jump}</kbd> e avance com <kbd>{movement}</kbd> na direção da borda amarela. O piloto a agarra no ar.</>],
    climb: ['Suba na laje', climbing ? <>O piloto está subindo…</> : <>Solte o botão de salto e pressione <kbd>{jump}</kbd> de novo enquanto estiver pendurado.</>],
    launch: ['Lance o drone', <>Pressione <kbd>{drone}</kbd> para passar o controle ao drone.</>],
    recall: ['Recolha o drone', <>Você pode subir com <kbd>{pad ? '✕ / A ou R1 / RB' : jump}</kbd>. Pressione <kbd>{drone}</kbd> de novo para voltar ao piloto.</>],
    relay: ['Ative o relé', <>{pad
      ? <>Mire no cristal âmbar com <kbd>L2 / LT</kbd> e dispare com <kbd>R2 / RT</kbd>.</>
      : <>Mire no cristal âmbar com <kbd>Botão direito / Q</kbd> e dispare com <kbd>Botão esquerdo / F</kbd>.</>}
      {!pad && !locked && <> Clique no cenário para usar o mouse ou olhe com as setas.</>}</>],
  } as const;
  const [title, description] = instructions[step];
  const index = tutorialSteps.indexOf(step);
  return (
    <section className="tutorial-hud" aria-label="Tutorial da Estação Maré">
      <header>
        <span className="micro">Estação Maré · Treino do cais</span>
        <button type="button" className="icon-button" aria-label="Pausar tutorial"
          title={pad ? 'Pausar (Options / Menu)' : 'Pausar (Esc)'} onClick={onPause}>
          <Pause /><kbd>{pad ? 'Options / Menu' : 'Esc'}</kbd>
        </button>
      </header>
      <div className="tutorial-steps" aria-hidden="true">
        {tutorialSteps.map((name, i) => <i key={name} className={i < index ? 'done' : i === index ? 'current' : ''} />)}
      </div>
      <div aria-live="polite" aria-atomic="true">
        <span className="tutorial-count">Etapa {index + 1} de {tutorialSteps.length}</span>
        <h2>{title}</h2>
        <p>{description}</p>
      </div>
    </section>
  );
}

export function TutorialDialog({ complete, onResume, onRestart, onLeave }: {
  complete: boolean;
  onResume: () => void;
  onRestart: () => void;
  onLeave: () => void;
}) {
  return (
    <div className="overlay">
      <section className="dialog tutorial-dialog" role="dialog" aria-modal="true" aria-labelledby="tutorial-title">
        <div className="dialog-accent">{complete ? <Flag /> : <Pause />}</div>
        <div className="micro">Estação Maré · Treino do cais</div>
        <h2 id="tutorial-title">{complete ? 'Treino concluído!' : 'Treino em pausa'}</h2>
        <p>{complete
          ? 'Você atravessou o vão, subiu pela borda, pilotou o drone e ativou o relé. O Desafio começa com os três relés da Estação Maré.'
          : 'Retome da etapa atual, repita a travessia ou volte ao menu. O treino não entra nos recordes do Desafio.'}</p>
        <button data-pad data-default data-back className="primary" onClick={complete ? onLeave : onResume}>
          {complete ? <ArrowLeft /> : <Play fill="currentColor" />}
          {complete ? 'Menu principal' : 'Continuar tutorial'}
          {!complete && <ArrowRight className="right-icon" />}
        </button>
        <button data-pad className="list-button" onClick={onRestart}><RotateCcw /> Reiniciar tutorial <ChevronRight /></button>
        {!complete && <button data-pad className="list-button" onClick={onLeave}><SkipForward /> Pular tutorial <ChevronRight /></button>}
      </section>
    </div>
  );
}
