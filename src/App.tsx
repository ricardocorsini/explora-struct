import { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  ChevronRight,
  CircleHelp,
  Crosshair,
  Fan,
  Flag,
  FolderOpen,
  Gamepad2,
  Heart,
  Keyboard,
  Layers3,
  LoaderCircle,
  Map as MapIcon,
  MapPin,
  Maximize2,
  Mouse,
  Pause,
  Play,
  Power,
  Radio,
  RotateCcw,
  ScanLine,
  Timer,
  TriangleAlert,
  Trophy,
  UserRound,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { PilotSelector } from './PilotSelector';
import { pilots } from './game/pilots';
import { Game } from './game/game';
import { damageLimit } from './game/attempts';
import { formatTime } from './game/records';
import { ImportDialog } from './ImportDialog';
import { InspectionPanel } from './InspectionPanel';
import { Minimap } from './Minimap';
import { TutorialDialog, TutorialHud } from './Tutorial';
import { initialView, type View } from './game/types';
import './style.css';

const controls = [
  ['Mover', 'W A S D', 'Analógico esquerdo'],
  ['Correr', 'Shift + movimento', 'Analógico até o fim ou L3'],
  ['Câmera', 'Mouse ou setas', 'Analógico direito'],
  ['Saltar mais alto', 'Segurar Espaço', 'Segurar ✕'],
  ['Agarrar uma borda no ar', 'Avançar em direção à borda', 'Mover em direção à borda'],
  ['Subir quando pendurado', 'Apertar Espaço de novo', 'Apertar ✕ de novo'],
  ['Soltar a borda', 'Mover para longe da laje', 'Analógico para longe da laje'],
  ['Impulso direcional', 'WASD + E', 'Analógico esquerdo + □'],
  ['Pilotar / recolher drone', 'V', '△'],
  ['Escanear relé em voo (Desafio)', 'E', '□'],
  ['Propulsor do drone', 'Segurar Espaço', 'Segurar ✕ ou R1'],
  ['Mirar', 'Segurar o botão direito', 'Segurar L2'],
  ['Disparar', 'Clicar ou segurar o esquerdo', 'R2'],
  ['Mira / disparo pelo teclado', 'Q / F', '—'],
  ['Equipar pulso / emissor de recorte', '1 / 2', 'Direcional ← / →'],
  ['Recortar para drone / personagem', 'Toque / segure e solte M1 ou F', 'Toque / segure e solte R2'],
  ['Recentrar câmera', 'C', 'R3'],
  ['Pausar', 'Esc', 'Options'],
];
const flightHeight = new Intl.NumberFormat('pt-BR', {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
  signDisplay: 'exceptZero',
});
const volumeFormat = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 3 });
const percentFormat = new Intl.NumberFormat('pt-BR', {
  style: 'percent',
  minimumFractionDigits: 2,
});
const splitFormat = new Intl.NumberFormat('pt-BR', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});
function Pace({ delta }: { delta: number }) {
  const pace = delta < 0 ? 'ahead' : delta > 0 ? 'behind' : 'even';
  const text = delta === 0 ? 'Mesmo tempo'
    : splitFormat.format(Math.abs(delta) / 100) + (delta < 0 ? ' s à frente' : ' s atrás');
  return <span className="split-pace" data-pace={pace}>{text}</span>;
}
function ChallengeClock({ time, splits, record, total }: Pick<View, 'time' | 'splits' | 'record' | 'total'>) {
  const split = splits.at(-1), reference = record?.[splits.length - 1], best = record?.at(-1);
  return (
    <div className="challenge-clock">
      <div className="clock-reading">
        <Timer size={16} aria-hidden="true" />
        <b role="timer" aria-label="Tempo do Desafio">{formatTime(time, splits.length === total ? 2 : 1)}</b>
      </div>
      <div className="clock-split" role="status" aria-atomic="true">
        {split === undefined ? (best !== undefined && <>Recorde {formatTime(best)}</>)
          : reference === undefined ? <>Parcial {formatTime(split)}</>
          : <Pace delta={split - reference} />}
      </div>
    </div>
  );
}
function ChallengeResult({ time, splits, record, recordResult }: Pick<View, 'time' | 'splits' | 'record' | 'recordResult'>) {
  return (
    <div className="challenge-result">
      <div className="result-clock">
        <div>
          <div className="micro">Tempo final</div>
          <strong>{formatTime(time)}</strong>
        </div>
        {recordResult && (
          <div className="result-record" data-improved={recordResult.improved}>
            <Trophy size={16} aria-hidden="true" />
            {recordResult.improved ? 'Novo recorde' : 'Recorde ' + formatTime(recordResult.bestTime)}
          </div>
        )}
      </div>
      <ol className="result-splits" aria-label="Tempos acumulados por ativação">
        {splits.map((split, index) => (
          <li key={index}>
            <span>{index + 1}ª ativação</span>
            <b>{formatTime(split)}</b>
            {record && <Pace delta={split - record[index]} />}
          </li>
        ))}
      </ol>
    </div>
  );
}
function formatDamage(value: number | null) {
  if (value === null) return 'Sem material estrutural';
  const label = percentFormat.format(value / 100);
  if (value > damageLimit && label === percentFormat.format(damageLimit / 100)) return '> ' + label;
  return label;
}
function Brand() {
  return (
    <div className="brand">
      <img
        className="brand-portrait"
        src="./explorastruct-lina-bo-bardi.webp"
        alt=""
        width="48"
        height="48"
      />
      <b>OpenStruct</b>
    </div>
  );
}
function App() {
  const canvasHost = useRef<HTMLDivElement>(null),
    marker = useRef<HTMLDivElement>(null),
    fileInput = useRef<HTMLInputElement>(null),
    game = useRef<Game | null>(null),
    previousPhase = useRef<View['phase']>(initialView.phase);
  const [v, setView] = useState<View>(initialView),
    [help, setHelp] = useState(false),
    [tab, setTab] = useState<'keys' | 'pad'>('keys');
  useEffect(() => {
    let g: Game;
    try {
      g = new Game(canvasHost.current!, marker.current!, setView);
      game.current = g;
      void g.open();
    } catch (err) {
      setView({
        ...initialView,
        phase: 'fatal',
        error:
          'Não foi possível iniciar o WebGL 2. Ative a aceleração gráfica do navegador ou tente outro navegador. ' +
          (err instanceof Error ? err.message : ''),
      });
    }
    return () => {
      g?.dispose();
      game.current = null;
    };
  }, []);
  useEffect(() => {
    const fromPilots = previousPhase.current === 'pilots' && v.phase === 'menu';
    previousPhase.current = v.phase;
    if (v.phase === 'playing' || v.phase === 'loading') return;
    const id = requestAnimationFrame(() =>
      document.querySelector<HTMLButtonElement>(fromPilots ? '.pilot-entry' : '[data-default]')?.focus({ preventScroll: true }),
    );
    return () => cancelAnimationFrame(id);
  }, [v.phase, help, !!v.importInfo?.dimensions]);
  function openHelp() {
    setTab(v.pad ? 'pad' : 'keys');
    setHelp(true);
  }
  const isMenu = v.phase === 'menu',
    isPlay = v.phase === 'playing',
    directInspection = v.phase === 'inspecting' && v.inspectionEntry === 'model',
    lost = v.phase === 'lost',
    won = v.phase === 'won',
    isOverlay = v.phase === 'paused' || won || lost;
  const bestTime = v.record?.at(-1);
  const inspectionSidebar = v.phase === 'inspecting' && (v.inspectionViews.open || v.minimap.open || v.inspectionPiece || v.inspectionIfcOpen ||
    v.inspectionMeasure.active || v.inspectionMeasure.results.length > 0);
  let airHint = '';
  if (isPlay && v.airAlert === 'warning') {
    airHint = 'Rasante! Esquive para o lado.';
    if (v.ledge) airHint = 'Rasante! Suba ou solte a borda.';
    if (v.flying) airHint = 'Rasante sobre o piloto!';
  }
  if (isPlay && v.airAlert === 'turn' && !v.flying && !v.ledge)
    airHint = 'Núcleo exposto! Use o emissor de pulso.';
  const openFile = () => fileInput.current?.click();
  const fullscreen = () => {
    try {
      if (document.fullscreenElement) void document.exitFullscreen();
      else void document.documentElement.requestFullscreen().catch(() => {});
    } catch {
      /* Ambiente de janela nativa. */
    }
  };
  return (
    <main
      className={'app ' + v.phase + (inspectionSidebar ? ' has-piece' : '')}
      onDragOver={(e) => {
        e.preventDefault();
      }}
      onDrop={(e) => {
        e.preventDefault();
        const f = e.dataTransfer.files[0];
        if (f && !v.tutorial && (isMenu || v.phase === 'paused' || v.phase === 'import' || (directInspection && !v.busy)) && !help)
          void game.current?.open(f);
      }}
    >
      <div className="viewport" ref={canvasHost} />
      <div className="world-marker" ref={marker} hidden>
        <i />
        <span />
      </div>
      <input
        ref={fileInput}
        type="file"
        accept=".glb,.ifc,model/gltf-binary,application/x-step"
        hidden
        aria-label="Escolher modelo GLB ou IFC"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) void game.current?.open(f);
        }}
      />
      {isMenu && (
        <>
          <div className="menu-shade" />
          <div className="mast" inert={help}>
            <Brand />
            <div className="top-actions">
              <button className="pilot-entry" data-pad onClick={() => game.current?.openPilots()}
                aria-label={'Escolher personagem. ' + pilots[v.pilot].name + ' em uso.'}>
                <UserRound /><span>Personagem</span><ChevronRight size={14} />
              </button>
              <span className="device">
                {v.pad ? <Gamepad2 /> : <Keyboard />}
                {v.pad ? 'Controle conectado' : 'Teclado e mouse'}
              </span>
              <button
                className="icon-button"
                data-pad
                title="Tela cheia"
                aria-label="Tela cheia"
                onClick={fullscreen}
              >
                <Maximize2 />
              </button>
            </div>
          </div>
          <section className="menu-panel" aria-label="Menu principal" inert={help}>
            <h1 className="game-title" aria-label="ExploraStruct">
              <span>EXPLORA</span>
              <span>STRUCT</span>
            </h1>
            <p className="premise">
              {v.mode === 'game'
                ? 'Cruze os vãos, desvie das sentinelas e reative os relés.'
                : 'Explore as lajes, vigas e escadas no seu ritmo.'}
            </p>
            <div className="mode-switch" aria-label="Modo de jogo">
              <button
                data-pad
                disabled={v.gameReady && !v.total}
                aria-pressed={v.mode === 'game'}
                onClick={() => game.current?.setMode('game')}
              >
                <Crosshair />
                Desafio
              </button>
              <button
                data-pad
                aria-pressed={v.mode === 'tour'}
                onClick={() => game.current?.setMode('tour')}
              >
                <MapPin />
                Passeio
              </button>
            </div>
            <div className="main-actions">
              <button
                data-pad
                data-default={!help ? true : undefined}
                className="primary"
                onClick={() => game.current?.play()}
              >
                <Play fill="currentColor" />
                <span>Jogar</span>
                <ArrowRight className="right-icon" />
              </button>
              {v.original && <button data-pad className="secondary" onClick={() => void game.current?.startTutorial()}>
                <Flag /> <span>Tutorial da Estação Maré</span>
              </button>}
              <button data-pad className="secondary" onClick={openFile}>
                <FolderOpen />
                <span>Abrir modelo</span>
                <small aria-hidden="true">GLB · IFC</small>
              </button>
            </div>
          </section>
          <footer className="menu-footer" inert={help}>
            <div className="minor-actions">
              <button data-pad onClick={openHelp}>
                <Gamepad2 />
                Controles
              </button>
              <span />
              <button data-pad onClick={() => game.current?.sound()}>
                {v.sound ? <Volume2 /> : <VolumeX />}Som {v.sound ? 'ligado' : 'desligado'}
              </button>
              <span />
              <button
                data-pad
                aria-label="Equipar drone"
                aria-pressed={v.droneEquipped}
                onClick={() => game.current?.equipDrone()}
              >
                <Fan />
                {v.droneEquipped ? 'Drone equipado' : 'Equipar drone'}
              </button>
            </div>
            <div className="model-card">
              <div className="card-mark">
                <Layers3 />
              </div>
              <div className="model-text">
                <div className="micro">{v.original ? 'Vão Livre · cenário' : 'Cenário atual'}</div>
                <strong title={v.model}>{v.model}</strong>
                {v.mode === 'game' && bestTime !== undefined && (
                  <small className="model-record"><Trophy size={12} aria-hidden="true" /> Recorde {formatTime(bestTime)}</small>
                )}
                {v.lastAttempt && (
                  <small className="last-attempt">
                    Última tentativa · {v.lastAttempt.model} ·{' '}
                    {v.lastAttempt.outcome === 'derrota estrutural' && 'Derrota por dano · '}
                    {formatDamage(v.lastAttempt.damagePercent)}
                  </small>
                )}
              </div>
              <div className="model-actions">
                <button data-pad title="Inspecionar modelo" aria-label="Inspecionar modelo"
                  onClick={() => game.current?.inspectModel()}>
                  <ScanLine />
                </button>
                <button
                  data-pad
                  title="Escolher ponto de partida"
                  aria-label="Escolher ponto de partida"
                  onClick={() => game.current?.pickSpawn()}
                >
                  <MapPin />
                </button>
                {!v.original && (
                  <button
                    data-pad
                    title="Voltar à Estação Maré"
                    aria-label="Voltar à Estação Maré"
                    onClick={() => void game.current?.open()}
                  >
                    <RotateCcw />
                  </button>
                )}
              </div>
            </div>
          </footer>
        </>
      )}
      {v.phase === 'pilots' && game.current && (
        <PilotSelector game={game.current} selected={v.previewPilot} />
      )}
      {v.phase === 'inspecting' && game.current && <InspectionPanel game={game.current} view={v} onPick={openFile} />}
      {isPlay && v.tutorial && v.tutorial !== 'complete' && (
        <TutorialHud step={v.tutorial} pad={v.tutorialPad} climbing={v.ledge === 'climbing'} locked={v.locked}
          onPause={() => game.current?.pause()} />
      )}
      {isPlay && !v.tutorial && (
        <>
          <div className="hud-top">
            <div className="hud-player">
              <span className="hud-logo">
                <Layers3 />
              </span>
              <div>
                <span className="micro">{v.mode === 'game' ? 'Energia' : 'Passeio'}</span>
                {v.mode === 'game' ? (
                  <div className="hearts" aria-label={v.hearts + ' de 3 de energia'}>
                    {[1, 2, 3].map((n) => (
                      <Heart key={n} size={14} className={n <= v.hearts ? 'full' : ''} />
                    ))}
                  </div>
                ) : (
                  <strong>{v.model}</strong>
                )}
              </div>
            </div>
            {v.flying && (
              <div className="hud-flight" aria-label="Instrumentos do drone">
                <Fan aria-hidden="true" />
                <div>
                  <span className="micro">Drone de exploração</span>
                  <strong>
                    {v.flightState === 'thrust'
                      ? 'Propulsor ligado'
                      : v.flightState === 'landed'
                        ? 'Pousado'
                        : 'Em voo'}
                  </strong>
                </div>
                <span
                  className="flight-height"
                  title="Altura em relação ao lançamento"
                  aria-label={
                    'Altura em relação ao lançamento, ' +
                    flightHeight.format(v.flightHeight) +
                    ' metros'
                  }
                >
                  {flightHeight.format(v.flightHeight)} m
                </span>
              </div>
            )}
            <div className="hud-objectives">
              <div className="hud-mission">
                <span className="damage-reading">
                  Dano <b>{formatDamage(v.damagePercent)}</b>
                </span>
                {v.mode === 'game' && (
                  <>
                    <Radio />
                    <span>
                      Relés{' '}
                      <b>
                        {v.complete} / {v.total}
                      </b>
                    </span>
                  </>
                )}
                {v.mode === 'tour' && (
                  <button
                    className="hud-inspect"
                    aria-label="Inspecionar"
                    title="Inspecionar (I)"
                    onClick={() => game.current?.startInspection()}
                  >
                    <ScanLine aria-hidden="true" /> Inspecionar
                  </button>
                )}
                <button type="button" aria-label="Minimapa" title="Minimapa (M)"
                  aria-expanded={v.minimap.open} aria-controls={v.minimap.open ? 'explora-minimap' : undefined}
                  onClick={() => game.current?.toggleMinimap()}>
                  <MapIcon size={17} aria-hidden="true" />
                </button>
                <button aria-label="Pausar" onClick={() => game.current?.pause()}>
                  <Pause size={17} />
                </button>
              </div>
              {v.mode === 'game' && <ChallengeClock time={v.time} splits={v.splits} record={v.record} total={v.total} />}
            </div>
          </div>
          {v.minimap.open && game.current && <Minimap game={game.current} view={v.minimap} inspect={false} disabled={false} />}
          {!v.flying && !v.ledge && (
            <div className="hud-tool">
              <span className="micro">
                {v.tool === 'cutter' ? 'Emissor de recorte' : v.tool === 'pulse' ? 'Emissor de pulso' : 'Equipamento'}
              </span>
              {v.tool === 'cutter' ? (
                <>
                  <strong>{v.largeCut ? 'Personagem · Ø 2,30 m' : 'Drone · Ø 1,20 m'}</strong>
                  <span>{v.mode === 'game' ? 'Cargas grandes · ' + v.largeCharges + ' / 2' : 'Cargas livres'}</span>
                </>
              ) : <strong>{v.pad ? '→' : '2'} · Equipar recorte</strong>}
            </div>
          )}
          {v.ledge ? (
            <div className="hud-foot" role="status">
              {v.ledge === 'climbing' ? <span>Subindo na laje…</span> : (
                <>
                  <strong>Pendurado na borda</strong>
                  <span><kbd>{v.pad ? '✕' : 'ESPAÇO'}</kbd> Subir</span>
                  <span>{v.pad ? 'Analógico' : 'WASD'} para longe da laje · Soltar</span>
                </>
              )}
            </div>
          ) : <div className="hud-foot">
            <span>
              <kbd>{v.pad ? (v.flying ? '✕ / R1' : '✕') : 'ESPAÇO'}</kbd>{' '}
              {v.flying ? 'Segurar para subir' : 'Saltar'}
            </span>
            <span>
              <kbd>{v.flying ? (v.pad ? 'L3' : 'SHIFT') : v.pad ? '□' : 'E'}</kbd>{' '}
              {v.flying ? 'Acelerar' : 'Impulso'}
            </span>
            {v.flying && v.mode === 'game' && <span><kbd>{v.pad ? '□' : 'E'}</kbd> Escanear relé</span>}
            {!v.flying && v.tool === 'cutter' ? (
              <>
                <span><kbd>{v.pad ? 'R2' : 'M1 / F'}</kbd> Toque para drone · segure e solte para personagem</span>
                <span><kbd>{v.pad ? '←' : '1'}</kbd> Pulso</span>
              </>
            ) : v.tool === 'pulse' && !v.flying && (
              <span>
                <kbd>{v.pad ? 'L2 / R2' : 'M2 / M1'}</kbd> Mirar / disparar
              </span>
            )}
            {v.droneEquipped && (
              <span>
                <kbd>{v.pad ? '△' : 'V'}</kbd> {v.flying ? 'Recolher drone' : 'Pilotar drone'}
              </span>
            )}
            {!v.locked && !v.pad && (
              <span className="unlocked">
                <Mouse size={13} /> Clique no cenário para capturar o mouse
              </span>
            )}
          </div>}
        </>
      )}
      {isPlay && v.tool && !v.flying && !v.ledge && (
        <div aria-hidden="true" className={'crosshair ' + (v.aim ? 'aim ' : '') + (v.target ? 'target' : '')}>
          <i /><i /><i /><i /><b />
        </div>
      )}
      {v.phase === 'placing' && (
        <>
          <div className="place-cross">+</div>
          <section className="placing-head">
            <span className="micro">Ponto de partida</span>
            <h2>Escolha uma laje</h2>
            <p>
              Clique no piso. Arraste para girar e use a roda para aproximar.
              {v.pad ? ' No controle, mire com o analógico direito e confirme com ✕.' : ''}
            </p>
            <button data-pad className="text-button" onClick={() => game.current?.menu()}>
              <ArrowLeft />
              Voltar
            </button>
          </section>
        </>
      )}
      {v.tutorial && (v.phase === 'paused' || v.phase === 'tutorial-complete') && (
        <TutorialDialog complete={v.phase === 'tutorial-complete'} onResume={() => game.current?.resume()}
          onRestart={() => game.current?.restartTutorial()} onLeave={() => game.current?.menu()} />
      )}
      {isOverlay && !help && !v.tutorial && (
        <div className="overlay">
          <section
            className="dialog pause-card"
            role="dialog"
            aria-modal="true"
            aria-labelledby="round-title"
          >
            <div className="dialog-accent">
              {lost ? <TriangleAlert /> : won ? <Flag /> : <Pause />}
            </div>
            <div className="micro">{v.model}</div>
            <h2 id="round-title">{lost ? 'Fim de partida.' : won ? 'Estação online.' : 'Em pausa.'}</h2>
            <p>
              Dano estrutural <b>{formatDamage(v.damagePercent)}</b>
              {v.originalVolume > 0 && (
                <>
                  {' '}
                  · {volumeFormat.format(v.removedVolume)} de{' '}
                  {volumeFormat.format(v.originalVolume)} m³ de material do jogo removidos
                </>
              )}
            </p>
            {won || lost ? (
              <>
                {lost ? (
                  <p>
                    O dano ultrapassou o limite de {damageLimit}%. Tempo de jogo{' '}
                    <b>{formatTime(v.time)}</b>.
                  </p>
                ) : (
                  <ChallengeResult time={v.time} splits={v.splits} record={v.record} recordResult={v.recordResult} />
                )}
                <button
                  data-pad
                  data-default
                  className="primary"
                  onClick={() => game.current?.play()}
                >
                  <RotateCcw />
                  {lost ? 'Tentar novamente' : 'Jogar de novo'}
                  <ArrowRight className="right-icon" />
                </button>
              </>
            ) : (
              <>
                <p>
                  {v.mode === 'game'
                    ? 'Relés ativados · ' + v.complete + ' / ' + v.total
                    : 'Exploração livre'}{' '}
                  <span className="separator">/</span> {formatTime(v.time)}
                </p>
                <button
                  data-pad
                  data-default
                  className="primary"
                  onClick={() => game.current?.resume()}
                >
                  <Play fill="currentColor" />
                  Continuar
                  <ArrowRight className="right-icon" />
                </button>
                {v.mode === 'tour' && (
                  <button data-pad className="list-button" onClick={() => game.current?.startInspection()}>
                    <ScanLine /> Inspecionar <ChevronRight />
                  </button>
                )}
                <button data-pad className="list-button" onClick={() => game.current?.respawn()}>
                  <MapPin />
                  Voltar ao ponto de retorno
                  <ChevronRight />
                </button>
                <button data-pad className="list-button" onClick={openFile}>
                  <FolderOpen />
                  Abrir modelo
                  <ChevronRight />
                </button>
                <button
                  data-pad
                  className="list-button equipment"
                  aria-label="Equipar drone"
                  aria-pressed={v.droneEquipped}
                  onClick={() => game.current?.equipDrone()}
                >
                  <Fan /> Drone de exploração{' '}
                  <strong>{v.droneEquipped ? 'Equipado' : 'Desequipado'}</strong>
                </button>
                <button data-pad className="list-button" onClick={openHelp}>
                  <Gamepad2 />
                  Controles
                  <ChevronRight />
                </button>
              </>
            )}
            <button data-pad className="list-button" onClick={() => game.current?.menu()}>
              <ArrowLeft />
              Menu principal
              <ChevronRight />
            </button>
          </section>
        </div>
      )}
      {help && (
        <div className="overlay">
          <section
            className="dialog help-card"
            role="dialog"
            aria-modal="true"
            aria-label="Controles"
          >
            <button
              data-pad
              data-back
              className="close"
              aria-label="Fechar controles"
              onClick={() => setHelp(false)}
            >
              <X />
            </button>
            <div className="dialog-accent">
              <Gamepad2 />
            </div>
            <h2>Controles</h2>
            <div className="mode-switch">
              <button
                data-pad
                data-default
                aria-pressed={tab === 'keys'}
                onClick={() => setTab('keys')}
              >
                <Keyboard />
                Teclado e mouse
              </button>
              <button data-pad aria-pressed={tab === 'pad'} onClick={() => setTab('pad')}>
                <Gamepad2 />
                Controle
              </button>
            </div>
            <dl>
              {controls
                .filter((c) => tab === 'keys' || c[2] !== '—')
                .map((c) => (
                  <div key={c[0]}>
                    <dt>{c[0]}</dt>
                    <dd>{c[tab === 'keys' ? 1 : 2]}</dd>
                  </div>
                ))}
            </dl>
            <p>
              {tab === 'pad'
                ? 'No menu, navegue pelo direcional e confirme com ✕.'
                : 'Para disparar mirando, mantenha o botão direito pressionado e clique com o esquerdo.'}
            </p>
          </section>
        </div>
      )}
      {v.phase === 'import' && v.importInfo && (
        <ImportDialog
          info={v.importInfo}
          adjusting={v.adjustingUnits}
          busy={v.busy}
          error={v.error}
          onCancel={() => game.current?.cancelImport()}
          onPick={openFile}
          onUnit={(unit) => game.current?.selectUnit(unit)}
          onUse={(action) => game.current?.confirmImport(action)}
        />
      )}
      {v.phase === 'loading' && (
        <div className="loading-screen">
          <Brand />
          <div className="loading-title">
            Explora<em>Struct</em>
          </div>
          <span>
            <LoaderCircle />
            {v.busy}
          </span>
        </div>
      )}
      {v.phase === 'fatal' && (
        <div className="overlay">
          <div className="dialog">
            <div className="dialog-accent">
              <Power />
            </div>
            <h2>Início interrompido</h2>
            <p>{v.error}</p>
            <button className="primary" onClick={() => location.reload()}>
              <RotateCcw />
              Tentar novamente
            </button>
          </div>
        </div>
      )}
      {v.error && v.phase !== 'fatal' && v.phase !== 'import' && !directInspection && (
        <div className="error-toast" role="alert">
          <CircleHelp />
          <span>{v.error}</span>
          <button data-pad aria-label="Fechar aviso" onClick={() => game.current?.clearError()}>
            <X />
          </button>
        </div>
      )}
      {(airHint || v.hint) && (isPlay || isMenu || v.phase === 'placing') && (
        <div className="toast" role="status">
          <span />
          {airHint || v.hint}
        </div>
      )}
    </main>
  );
}
export default App;
