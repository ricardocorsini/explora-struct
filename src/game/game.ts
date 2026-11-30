import * as T from 'three';
import { readAttempts, resolveOutcome, saveAttempt, type Attempt } from './attempts';
import { Scenery } from './scenery';
import { Input, type InspectionPointer } from './input';
import { cutRadii, findCutTarget, largeCharges, previewRing } from './cutter';
import type { MovementAction, Player } from './player';
import type { Mission } from './mission';
import { AudioFX } from './audio';
import type { Level } from './level';
import { ModelScene, validateSceneScale } from './model-scene';
import { prepareModel, disposeDecoders, IfcDetailsReader, type PreparedModel } from '../import/model';
import { metresPerUnit, modelFormat, type UnitChoice } from '../import/units';
import { initialView, type ImportAction, type Mode, type View } from './types';
import { AttemptClock, ChallengeRecords, courseKey } from './records';
import { advanceTutorial, type TutorialAction } from './tutorial';
import type { TutorialPier } from './tutorial-pier';
import { PilotStudio } from './pilot-studio';
import { readPilot, type PilotId } from './pilots';
import { avatar, releaseObject } from './art';
import { InspectionCamera, type InspectionPreset } from './inspection-camera';
import { InspectionSection, type SectionAxis } from './inspection-section';
import { InspectionSelection, type InspectionPiece } from './inspection-selection';
import { initialMeasurement, InspectionMeasurement, snapRadius, type MeasureUnit } from './inspection-measure';
import { inspectionOpacity, type InspectionStyle } from './inspection-styles';
import { allIfc, ifcFilterActive, ifcMatches, type IfcFilters } from './ifc-tree';
import { activeMapLayer, buildMinimap, initialMinimap, type MapPoint, type MinimapKey, type MinimapState, type MinimapTrack } from './minimap';
import {
  initialInspectionViews, InspectionViewStore, inspectionViewKey, noteTextLimit, viewNameLimit,
  type InspectionNoteAnchor, type InspectionViewsState, type InspectionViewState,
} from './inspection-views';

type PlayRuntime = typeof import('./play-runtime');
const afterPaint = () => new Promise<void>((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));
const preparationHelp = 'A inspeção continua disponível. Você pode ajustar a unidade ou abrir outro modelo.';

export class Game {
  private view: View = { ...initialView };
  private renderer: T.WebGLRenderer;
  private stage = new Scenery();
  private camera = new T.PerspectiveCamera(44, 1, 0.055, 1100);
  private inspection: InspectionCamera;
  private inspectionSection?: InspectionSection;
  private inspectionActors?: { pilot: boolean; drone: boolean };
  private inspectionSelection?: InspectionSelection;
  private inspectionTarget?: InspectionPiece;
  private inspectionBounds?: T.Box3;
  private inspectionDetails?: IfcDetailsReader;
  private inspectionVersion = 0;
  private readonly savedViews = new InspectionViewStore();
  private readonly noteMarker: HTMLDivElement;
  private readonly notePoint = new T.Vector3();
  private notePiece?: { globalId: string; part: InspectionPiece | null };
  private measurements?: InspectionMeasurement;
  private measurePointer: InspectionPointer | null = null;
  private lastMeasurePointer: InspectionPointer | null = null;
  private measureDirty = true;
  private readonly measureMatrix = new T.Matrix4();
  private readonly lastMeasureMatrix = new T.Matrix4();
  private readonly measureViewport = new T.Vector2();
  private firstInspectionFrame = false;
  private input: Input;
  private audio = new AudioFX();
  private ring = previewRing();
  private cutRay = new T.Ray();
  private chest = new T.Vector3();
  private level?: Level;
  private loaded?: ModelScene;
  private preferredSpawn?: T.Vector3;
  private runtime?: PlayRuntime;
  private player?: Player;
  private mission?: Mission;
  private studio?: PilotStudio;
  private studioActor?: ReturnType<typeof avatar>;
  pilotPane: HTMLElement | null = null;
  private disposed = false;
  private pending?: PreparedModel;
  private request?: AbortController;
  private preparing?: AbortController;
  private returnTo: 'menu' | 'paused' | 'inspecting' = 'menu';
  private raf = 0;
  private prior = 0;
  private elapsed = 0;
  private runClock = new AttemptClock();
  private records = new ChallengeRecords();
  private recordCourse: string | null = null;
  private attemptActive = false;
  private tutorialJumped = false;
  private nextDamageCheck = 0;
  private minimapBuild = 0;
  private nextMapSample = 0;
  private onPageHide = (event: PageTransitionEvent) => {
    if (!event.persisted) this.finishAttempt('interrompida');
  };

  private sampleDamage() {
    const damage = this.level!.measureDamage();
    const sample = {
      damagePercent: damage.originalVolume ? damage.percent : null,
      originalVolume: damage.originalVolume,
      removedVolume: damage.removedVolume,
    };
    this.patch(sample);
    return sample;
  }

  private finishAttempt(fallback: 'concluída' | 'interrompida' | null) {
    if (!this.attemptActive || !this.level) return;
    const damage = this.sampleDamage();
    const completed = this.view.mode === 'game' && this.mission?.complete;
    // Sair durante o efeito do último relé também encerra a missão como concluída.
    const outcome = resolveOutcome(
      damage.damagePercent,
      completed && fallback === 'interrompida' ? 'concluída' : fallback,
    );
    if (!outcome) return;
    this.attemptActive = false;
    this.runClock.stop();
    const row: Attempt = {
      model: this.view.model,
      mode: this.view.mode,
      outcome,
      endedAt: new Date().toISOString(),
      ...damage,
    };
    saveAttempt(row);
    const recordResult = outcome === 'concluída' && this.recordCourse
      ? this.records.save(this.recordCourse, this.view.splits, this.view.total)
      : null;
    this.patch({ lastAttempt: row, recordResult });
    return row;
  }
  private debt = 0;
  private clock = 0;
  private hintUntil = 0;
  private winAt = 0;
  private orbit = 0.66;
  private elevation = 0.36;
  private framing = 1;
  private observer: ResizeObserver;
  private anchor = new T.Vector3();
  private dir = new T.Vector3();
  private markerPoint = new T.Vector3();
  constructor(
    private host: HTMLDivElement,
    private marker: HTMLDivElement,
    private update: (v: View) => void,
  ) {
    this.stage.scene.add(this.ring);
    this.renderer = new T.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
      alpha: false,
    });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 1.6));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = T.PCFShadowMap;
    this.renderer.toneMapping = T.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.04;
    const canvas = this.renderer.domElement;
    canvas.tabIndex = -1;
    canvas.setAttribute('aria-label', 'Cenário 3D de ExploraStruct');
    host.appendChild(canvas);
    this.noteMarker = document.createElement('div');
    this.noteMarker.className = 'inspection-note-marker';
    this.noteMarker.setAttribute('aria-hidden', 'true');
    this.noteMarker.hidden = true;
    host.appendChild(this.noteMarker);
    this.inspection = new InspectionCamera(canvas);
    this.input = new Input(canvas, {
      phase: () => this.view.phase,
      pause: () => this.pause(),
      back: () => this.back(),
      inspect: () => this.startInspection(),
      minimap: () => this.toggleMinimap(),
      pick: (x, y) => void this.pickInspection(x, y),
      measure: (point) => this.markInspectionMeasure(point),
      hover: (point) => { if (this.measurements?.state.active) this.measurePointer = point; },
      confirm: (x, y) => this.place(x, y),
      connected: (v) => this.patch({ pad: v }),
      lock: (v) => this.patch({ locked: v }),
    });
    try {
      this.view.pilot = readPilot(localStorage.getItem('vao-livre.piloto'));
      this.audio.enabled = localStorage.getItem('vao-livre.som') !== 'off';
      this.view.droneEquipped = localStorage.getItem('vao-livre.drone') !== 'off';
    } catch {
      /* Preferências opcionais. */
    }
    this.patch({ sound: this.audio.enabled });
    this.patch({ lastAttempt: readAttempts().at(-1) ?? null });
    window.addEventListener('pagehide', this.onPageHide);
    this.observer = new ResizeObserver(() => this.resize());
    this.observer.observe(host);
    this.resize();
    canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      this.preparing?.abort();
      this.discardImport();
      this.closeInspection();
      this.pause();
      this.finishAttempt('interrompida');
      this.patch({
        phase: 'fatal',
        error: 'A placa de vídeo perdeu o contexto 3D. Reabra o jogo para continuar.',
      });
    });
    this.raf = requestAnimationFrame(this.frame);
  }
  private patch(fields: Partial<View>) {
    if (Object.entries(fields).every(([k, v]) => this.view[k as keyof View] === v)) return;
    this.view = { ...this.view, ...fields };
    this.update(this.view);
  }
  private resize() {
    const w = Math.max(1, this.host.clientWidth),
      h = Math.max(1, this.host.clientHeight);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.inspection.resize(w, h);
    this.measureDirty = true;
  }
  private discardImport() {
    this.request?.abort();
    this.request = undefined;
    if (this.pending && this.pending !== this.loaded?.asset) releaseObject(this.pending.content);
    this.pending = undefined;
  }
  async open(file?: File) {
    if (this.disposed || this.preparing || this.view.tutorial) return;
    const phase = this.view.phase;
    if (phase !== 'import')
      this.returnTo = phase === 'paused' || phase === 'inspecting' ? phase : 'menu';
    this.discardImport();
    const request = new AbortController();
    this.request = request;
    try {
      if (file) {
        const format = modelFormat(file.name);
        performance.mark('explorastruct:model-import-start');
        this.patch({
          phase: 'import',
          adjustingUnits: false,
          importInfo: {
            filename: file.name,
            format,
            dimensions: null,
            declared: null,
            choice: null,
          },
          busy: 'Lendo o modelo…',
          error: '',
          hint: '',
        });
      } else {
        this.patch({
          phase: 'loading',
          importInfo: null,
          busy: 'Carregando Estação Maré…',
          error: '',
          hint: '',
        });
      }
      const candidate = await prepareModel(file, request.signal, (s) => {
        if (!request.signal.aborted) this.patch({ busy: s });
      });
      if (request.signal.aborted) {
        releaseObject(candidate.content);
        return;
      }
      this.pending = candidate;
      if (file) {
        this.patch({ importInfo: candidate.info, busy: '' });
      } else {
        this.installModel(candidate, 1, 'm');
        this.request = undefined;
        this.menu();
      }
    } catch (err) {
      if (request.signal.aborted) return;
      const message = err instanceof Error ? err.message : 'Não foi possível abrir o modelo.';
      if (this.view.phase === 'import' && this.view.importInfo?.filename === file?.name) {
        this.patch({ busy: '', error: message });
      } else {
        this.discardImport();
        this.patch({
          phase: this.loaded ? this.returnTo : 'fatal',
          importInfo: null,
          busy: '',
          error: message,
        });
      }
    }
  }
  selectUnit(choice: UnitChoice) {
    const info = this.view.importInfo;
    if (this.view.phase !== 'import' || !info?.dimensions || this.view.busy) return;
    if (metresPerUnit(choice, info.declared) === null) return;
    this.patch({ importInfo: { ...info, choice }, error: '' });
  }
  cancelImport() {
    if (this.view.phase !== 'import') return;
    this.discardImport();
    this.patch({ phase: this.returnTo, importInfo: null, adjustingUnits: false, error: '', busy: '' });
  }
  confirmImport(action: ImportAction) {
    const info = this.view.importInfo, asset = this.pending;
    if (this.view.phase !== 'import' || !asset || !info?.choice || this.view.busy) return;
    const factor = metresPerUnit(info.choice, info.declared);
    if (factor === null) return;
    if (action === 'inspect') performance.mark('explorastruct:inspection-requested');
    try {
      this.installModel(asset, factor, info.choice);
      this.request = undefined;
    } catch (err) {
      this.patch({ error: err instanceof Error ? err.message : 'Não foi possível abrir a estrutura.' });
      return;
    }
    this.patch({ importInfo: null, adjustingUnits: false, error: '', busy: '' });
    if (action === 'menu') this.menu();
    else {
      if (this.inspectionSelection) this.patch({ phase: 'inspecting' });
      else this.beginInspection('model');
      if (action === 'inspect') this.firstInspectionFrame = true;
      else void this.play(this.view.mode);
    }
  }
  private installModel(asset: PreparedModel, metres: number, unit: UnitChoice) {
    validateSceneScale(asset, metres);
    const current = this.loaded?.asset === asset ? this.loaded : undefined;
    if (current?.metres === metres) {
      current.unit = unit;
      this.pending = undefined;
      return;
    }
    const scene = current ?? new ModelScene(asset, metres, unit, this.renderer);
    this.finishAttempt('interrompida');
    if (current) {
      this.closeInspection();
      this.resetMinimap();
      this.releaseLevel();
      scene.setUnits(metres, unit);
    } else {
      this.releaseModel();
      this.loaded = scene;
      this.stage.scene.add(scene.root);
    }
    this.pending = this.preferredSpawn = undefined;
    this.stage.fit(scene.box, asset.original);
    this.orbit = 0.72;
    this.elevation = 0.37;
    this.framing = 1;
    this.patch({
      model: scene.title,
      original: asset.original,
      gameReady: false,
      total: 0,
      complete: 0,
      hearts: 3,
      time: 0,
      splits: [],
      record: this.courseRecord(),
      damagePercent: null,
      originalVolume: 0,
      removedVolume: 0,
      recordResult: null,
      aim: false,
      target: false,
      flying: false,
      hint: '',
      error: '',
      busy: '',
    });
    this.preview();
  }
  private courseRecord() {
    const layout = this.level?.layout, scene = this.loaded;
    if (!scene || !layout?.relays.length) {
      this.recordCourse = null;
      return null;
    }
    this.recordCourse = courseKey(scene.asset.modelId, scene.metres, layout);
    return this.records.read(this.recordCourse, layout.relays.length);
  }
  private releaseLevel() {
    this.player?.dispose();
    this.mission?.dispose();
    this.level?.dispose();
    this.level = undefined;
    this.player = undefined;
    this.mission = undefined;
  }
  private releaseModel() {
    this.resetMinimap();
    this.closeInspection();
    this.releaseLevel();
    this.loaded?.dispose();
    this.loaded = undefined;
  }
  clearError() {
    this.patch({ error: '' });
  }
  openPilots() {
    if (this.view.phase !== 'menu') return;
    this.input.clear();
    this.studioActor = avatar();
    this.studioActor.setPilot(this.view.pilot);
    this.studio = new PilotStudio(this.studioActor);
    this.marker.hidden = true;
    this.patch({ phase: 'pilots', previewPilot: this.view.pilot, hint: '' });
  }
  previewPilot(id: PilotId) {
    if (this.view.phase !== 'pilots') return;
    this.studioActor?.setPilot(id);
    this.patch({ previewPilot: id });
  }
  rotatePilot(angle: number) {
    this.studio?.rotate(angle);
  }
  closePilots(confirm: boolean) {
    if (this.view.phase !== 'pilots') return;
    const pilot = confirm ? this.view.previewPilot : this.view.pilot;
    this.disposeStudio();
    this.player?.actor.setPilot(pilot);
    this.patch({ phase: 'menu', pilot, previewPilot: pilot });
    this.preview();
    if (confirm) {
      try { localStorage.setItem('vao-livre.piloto', pilot); } catch { /* Disponível nesta sessão. */ }
    }
  }
  private disposeStudio() {
    this.studio?.dispose();
    if (this.studioActor) releaseObject(this.studioActor.root, true);
    this.studio = this.studioActor = undefined;
  }
  setMode(mode: Mode) {
    if (this.view.phase !== 'menu' || (mode === 'game' && this.level && !this.view.total)) return;
    this.patch({ mode });
    this.mission?.showObjectives(mode === 'game');
  }
  equipDrone() {
    if (this.view.tutorial || (this.view.phase !== 'menu' && this.view.phase !== 'paused')) return;
    const equipped = !this.view.droneEquipped;
    this.player?.scout.setEquipped(equipped);
    this.patch({ droneEquipped: equipped, flying: this.player?.scout.active ?? false });
    try {
      localStorage.setItem('vao-livre.drone', equipped ? 'on' : 'off');
    } catch {
      /* A escolha continua válida nesta sessão. */
    }
  }
  private toggleFlight(player: Player) {
    const drone = player.scout;
    if (!drone.equipped) {
      this.hint('Equipe o drone no menu de pausa para pilotá-lo.');
      return;
    }
    if (drone.active) drone.recall();
    else if (!drone.launch()) {
      this.hint('Aproxime-se de um espaço livre para lançar o drone.');
      return;
    }
    this.cancelCut();
    this.input.handOver();
    this.audio.play(drone.active ? 'launch' : 'recall');
    this.patch({ flying: drone.active, aim: false, target: false, hint: '' });
    return drone.active ? 'launched' : 'recalled';
  }
  sound() {
    this.audio.unlock();
    this.audio.enabled = !this.audio.enabled;
    this.patch({ sound: this.audio.enabled });
    try {
      localStorage.setItem('vao-livre.som', this.audio.enabled ? 'on' : 'off');
    } catch {
      /* Sessão local. */
    }
    if (this.audio.enabled) this.audio.play('start');
  }
  play(mode: Mode = this.view.mode, storeyId?: number, mapPoint?: MapPoint) {
    return this.prepareActivity(mode, storeyId, mapPoint);
  }
  startTutorial() {
    if (this.view.phase === 'menu' && this.loaded?.asset.original)
      return this.prepareActivity('tutorial');
  }
  private async prepareActivity(activity: Mode | 'tutorial', storeyId?: number, mapPoint?: MapPoint) {
    const phase = this.view.phase;
    const tutorial = activity === 'tutorial';
    const mode = tutorial ? this.view.mode : activity;
    const targeted = storeyId !== undefined || mapPoint !== undefined;
    const direct = phase === 'inspecting' && (this.view.inspectionEntry === 'model' || targeted);
    const scene = this.loaded;
    if (!scene || this.preparing || this.view.tutorial || (!direct && phase !== 'menu' && phase !== 'won' && phase !== 'lost')) return;
    this.audio.unlock();
    const reuse = !tutorial && this.level && !this.level.hasCuts && this.level.measureDamage().removedVolume === 0
      ? this.level : undefined;
    if (reuse && !targeted) {
      this.enterMode(mode);
      return;
    }
    const previousLayout = targeted || tutorial ? undefined : this.level?.layout;
    const retainedSpawn = tutorial ? this.preferredSpawn ?? this.level?.layout.spawn.clone() : undefined;
    const restoring = !reuse && (scene.hasGameplayCuts || (!tutorial && !!this.level));
    const request = new AbortController();
    this.preparing = request;
    this.patch({
      phase: direct ? 'inspecting' : 'loading',
      busy: tutorial ? 'Montando o treino do cais…' : reuse ? 'Validando o ponto de partida…' :
        restoring ? 'Restaurando a estrutura…' : 'Preparando colisões e caminhos…',
      error: '',
    });
    let replacement: ModelScene | undefined;
    try {
      // Deixa o estado de preparação chegar à tela antes do trabalho de colisão.
      await afterPaint();
      if (request.signal.aborted) return;
      if (reuse && this.runtime && targeted) {
        const runtime = this.runtime;
        const validate = () => mapPoint ? runtime.minimapSpawn(scene, reuse.world, reuse.terrain, mapPoint, storeyId)
          : runtime.ifcStoreySpawn(scene, reuse.world, reuse.terrain, storeyId!);
        const spawn = this.inspectionSelection ? this.inspectionSelection.withUnfilteredModel(validate) : validate();
        this.finishAttempt('interrompida');
        this.updateLevelSpawn(reuse, this.runtime, spawn);
        this.markTargetSpawn(spawn, storeyId, mapPoint);
        this.patch({ busy: '' });
        this.enterMode(mode);
        return;
      }
      if (restoring) {
        const asset = await prepareModel(scene.asset.sourceFile, request.signal);
        if (request.signal.aborted) {
          releaseObject(asset.content);
          return;
        }
        try {
          replacement = new ModelScene(asset, scene.metres, scene.unit, this.renderer);
        } catch (err) {
          releaseObject(asset.content);
          throw err;
        }
        this.patch({ busy: 'Preparando colisões e caminhos…' });
      }
      performance.mark('explorastruct:physics-preparation-start', { detail: { mode: activity, metres: scene.metres } });
      const runtime = this.runtime ??= await import('./play-runtime');
      await runtime.initEngines();
      if (request.signal.aborted) return;
      const build = () => runtime.buildLevel(replacement ?? scene, {
        tutorial, previousLayout, storeyId, mapPoint, preferredSpawn: targeted || tutorial ? undefined : this.preferredSpawn,
      });
      const level = !replacement && this.inspectionSelection
        ? this.inspectionSelection.withUnfilteredModel(build)
        : build();
      let player: Player | undefined, mission: Mission;
      try {
        player = new runtime.Player(level, new T.Group(), this.audio);
        player.actor.setPilot(this.view.pilot);
        player.scout.setEquipped(this.view.droneEquipped);
        mission = new runtime.Mission(level, this.audio, (s) => this.hint(s));
        mission.showObjectives(false);
        player.hide();
      } catch (err) {
        player?.dispose();
        level.dispose();
        throw err;
      }
      if (replacement) {
        this.finishAttempt('interrompida');
        const openMap = this.view.minimap.open;
        this.releaseModel();
        this.loaded = replacement;
        this.stage.scene.add(replacement.root);
        this.stage.fit(replacement.box, replacement.asset.original);
        replacement = undefined;
        if (openMap && !tutorial) this.patchMinimap({ open: true });
      } else if (tutorial) this.releaseLevel();
      this.level = level;
      this.player = player;
      this.mission = mission;
      this.preferredSpawn = retainedSpawn;
      this.stage.scene.add(player.actor.root, mission.root);
      performance.mark('explorastruct:physics-ready', {
        detail: { metres: scene.metres, spawn: level.layout.spawn.toArray() },
      });
      if (tutorial) {
        this.resetMinimap();
        this.resetTutorial();
        return;
      }
      this.markTargetSpawn(level.layout.spawn, storeyId, mapPoint);
      this.patch({ phase, busy: '', gameReady: true, total: mission.beacons.length, record: this.courseRecord() });
      if (direct && !this.inspectionSelection && mode === 'game' && !mission.beacons.length)
        this.beginInspection('model');
      this.enterMode(mode);
      if (!level.spawnAccepted && this.view.phase === 'playing')
        this.hint('O ponto escolhido não está livre. A partida usa um ponto válido automático.');
    } catch (err) {
      if (request.signal.aborted) return;
      const reason = err instanceof Error ? err.message : 'Não foi possível preparar a partida.';
      this.patch({
        phase,
        busy: '',
        error: direct && this.view.inspectionEntry === 'model' ? reason + ' ' + preparationHelp : reason,
      });
    } finally {
      replacement?.dispose();
      if (this.preparing === request) this.preparing = undefined;
    }
  }
  private markTargetSpawn(spawn: T.Vector3, storeyId?: number, point?: MapPoint) {
    if (storeyId !== undefined)
      performance.mark('explorastruct:ifc-storey-spawn', { detail: { storeyId, spawn: spawn.toArray() } });
    if (point) performance.mark('explorastruct:minimap-spawn', { detail: { storeyId, point, spawn: spawn.toArray() } });
  }
  private enterMode(mode: Mode) {
    if (mode === 'game' && !this.mission?.beacons.length) {
      this.patch({ mode: 'tour', error: 'O cenário não tem espaço para os objetivos do Desafio. Escolha Passeio a pé para explorar.' });
      return;
    }
    this.closeInspection();
    this.patch({ mode });
    this.startAttempt();
  }
  private startAttempt() {
    if (!this.level || !this.mission || !this.player) return;
    this.cancelCut();
    this.patch({ tool: this.view.mode === 'game' ? 'pulse' : null, largeCharges, largeCut: false });
    this.attemptActive = true;
    this.nextDamageCheck = 0;
    this.sampleDamage();
    this.mission.reset();
    this.player.armed = this.view.mode === 'game';
    this.player.checkpoint.copy(this.level.layout.spawn);
    this.player.reset(true);
    this.mission.showObjectives(this.view.mode === 'game');
    this.elapsed = this.winAt = this.debt = 0;
    this.runClock.reset();
    this.patch({
      hearts: 3,
      complete: 0,
      time: 0,
      splits: [],
      record: this.courseRecord(),
      recordResult: null,
      flying: false,
      hint: '',
      error: '',
    });
    this.enter();
    this.sampleMinimap(true);
    if (this.view.minimap.open) void this.loadMinimap();
    this.audio.play('start');
    if (this.view.mode === 'game') this.hint('Mire e dispare nos relés âmbar.');
  }
  restartTutorial() {
    if (this.view.tutorial && (this.view.phase === 'paused' || this.view.phase === 'tutorial-complete'))
      this.resetTutorial();
  }
  private resetTutorial() {
    if (!this.level?.practice || !this.player || !this.mission) return;
    this.cancelCut();
    this.tutorialJumped = false;
    this.elapsed = this.winAt = 0;
    this.runClock.reset();
    this.mission.reset();
    this.mission.showObjectives(false);
    this.player.armed = false;
    this.player.scout.setEquipped(true);
    this.player.checkpoint.copy(this.level.layout.spawn);
    this.player.reset(true);
    this.patch({
      tutorial: 'jump', tutorialPad: this.input.padActive, tool: null,
      hearts: 3, complete: 0, time: 0, splits: [], flying: false, flightState: 'coast',
      busy: '', hint: '', error: '',
    });
    this.enter();
    this.audio.play('start');
  }
  private tutorialMovement(pier: TutorialPier, player: Player, action?: MovementAction) {
    if (this.view.tutorial === 'jump') {
      if (action === 'jumped' && pier.onDeparture(player.previous)) this.tutorialJumped = true;
      if (this.tutorialJumped && player.grounded && pier.onLanding(player.feet)) {
        player.checkpoint.copy(pier.afterJump);
        this.advanceTutorial('crossed');
      }
    } else if (action === 'grabbed' && pier.atLedge(player.feet)) this.advanceTutorial('grabbed');
    else if (action === 'released') this.advanceTutorial('released');
    else if (action === 'climbed' && this.view.tutorial === 'climb') {
      player.checkpoint.copy(pier.afterClimb);
      this.advanceTutorial('climbed');
    }
  }
  private advanceTutorial(action: TutorialAction) {
    const step = this.view.tutorial;
    if (!step) return;
    const tutorial = advanceTutorial(step, action);
    if (step === tutorial) return;
    this.patch({ tutorial });
    if (tutorial === 'relay') {
      this.mission?.showObjectives(true);
      this.player!.armed = true;
      this.patch({ tool: 'pulse' });
    } else if (tutorial === 'complete') {
      this.patch({ phase: 'tutorial-complete', hint: '', aim: false, target: false });
      this.releaseControls();
      this.audio.play('win');
    }
  }
  private enter() {
    this.input.clear();
    this.debt = 0;
    this.prior = performance.now();
    this.patch({
      phase: 'playing',
      airAlert: null,
      ledge: this.player?.ledgeState ?? null,
      flying: this.player?.scout.active ?? false,
      aim: false,
      target: false,
      error: '',
    });
    this.camera.clearViewOffset();
    this.renderer.domElement.focus({ preventScroll: true });
    if (!this.input.padActive) this.input.requestLock();
    if (this.player?.scout.active) {
      this.player.scout.frame(this.camera, 1, 0, this.elapsed);
    } else if (this.player) {
      this.player.look(this.input, 1);
      this.player.frame(this.camera, 1, 1, 0);
    }
    if (this.attemptActive && !this.mission?.complete) this.runClock.resume();
  }
  pause() {
    if (this.view.phase !== 'playing') return;
    this.runClock.stop();
    if (!this.view.tutorial && this.checkResult(this.view.mode === 'game' && !!this.mission?.complete)) return;
    this.patch({ phase: 'paused', time: this.runClock.time(), aim: false, target: false });
    this.releaseControls();
  }
  private releaseControls() {
    this.cancelCut();
    if (this.player) this.player.scout.thrusting = false;
    this.audio.thruster(false);
    this.input.clear();
    if (document.pointerLockElement === this.renderer.domElement) document.exitPointerLock();
  }
  private checkResult(victory: boolean) {
    const result = this.finishAttempt(victory ? 'concluída' : null);
    if (!result) return false;
    const won = result.outcome === 'concluída';
    this.patch({
      phase: won ? 'won' : 'lost',
      time: this.runClock.time(),
      hint: '',
      aim: false,
      target: false,
    });
    this.releaseControls();
    this.audio.play(won ? 'win' : 'hit');
    return true;
  }
  resume() {
    if (this.view.phase === 'paused') this.enter();
  }
  startInspection() {
    const { phase, mode } = this.view;
    if (this.view.tutorial || mode !== 'tour' || (phase !== 'playing' && phase !== 'paused') || !this.level)
      return false;
    return this.beginInspection('walk');
  }
  inspectModel() {
    if (this.view.phase === 'menu') this.beginInspection('model');
  }
  adjustInspectionUnit() {
    const scene = this.loaded;
    if (this.view.phase !== 'inspecting' || this.view.inspectionEntry !== 'model' ||
        this.preparing || !scene?.asset.sourceFile) return;
    this.discardImport();
    this.returnTo = 'inspecting';
    this.pending = scene.asset;
    this.patch({
      phase: 'import',
      importInfo: { ...scene.asset.info, choice: scene.unit },
      adjustingUnits: true,
      busy: '',
      error: '',
    });
  }
  private beginInspection(entry: View['inspectionEntry']) {
    const scene = this.loaded, player = this.player;
    if (!scene || this.inspectionSelection) return false;
    if (entry === 'walk') this.runClock.stop();
    this.inspection.open(scene.box);
    this.inspectionSection = new InspectionSection(scene.box);
    const extra = scene.root.children.filter((node) => node !== scene.placement);
    this.inspectionSelection = new InspectionSelection(
      scene.asset.content, scene.asset.ifcFaceOwners, extra, scene.asset.ifcSpatial,
    );
    this.stage.scene.add(this.inspectionSelection.objects);
    if (player) {
      const { root, scout } = player.actor;
      this.inspectionActors = { pilot: root.visible, drone: scout.root.visible };
      root.visible = scout.root.visible = false;
    }
    this.mission?.showObjectives(false);
    this.stage.setInspection(true);
    this.marker.hidden = true;
    this.patch({
      phase: 'inspecting',
      inspectionEntry: entry,
      inspectionPreset: this.inspection.preset,
      inspectionPiece: null,
      inspectionVisibility: 'all',
      inspectionViews: { ...initialInspectionViews, items: this.savedViews.read(inspectionViewKey(scene.asset.modelId, scene.metres)) },
      inspectionMeasure: initialMeasurement,
      inspectionStyle: 'original',
      inspectionOpacity: inspectionOpacity.initial,
      inspectionIfc: scene.asset.ifcSpatial ?? null,
      inspectionIfcOpen: false,
      inspectionIfcFilters: allIfc,
      inspectionIfcNotice: '',
      inspectionSection: null,
      inspectionSectionAxes: this.inspectionSection.availableAxes,
      aim: false,
      target: false,
      hint: '',
      error: '',
    });
    const map = this.view.minimap;
    this.patchMinimap({
      layer: entry === 'walk' ? map.track?.layer ?? map.layer : map.data?.layers[1]?.key ?? 'all',
      target: null, track: entry === 'model' ? null : map.track,
    });
    this.sampleMinimap(true);
    if (map.open) void this.loadMinimap();
    // O evento de saída do pointer lock não pode reabrir a pausa.
    this.releaseControls();
    return true;
  }
  setInspectionPreset(preset: InspectionPreset) {
    if (this.view.phase !== 'inspecting') return;
    this.inspection.setPreset(preset);
    this.patch({ inspectionPreset: this.inspection.preset });
  }
  setInspectionStyle(style: InspectionStyle) {
    if (this.view.phase !== 'inspecting' || this.view.busy) return;
    if (this.inspectionSelection?.setStyle(style)) this.patch({ inspectionStyle: style });
  }
  setInspectionOpacity(percent: number) {
    if (this.view.phase !== 'inspecting' || this.view.busy || !this.inspectionSelection) return;
    this.patch({ inspectionOpacity: this.inspectionSelection.setOpacity(percent) });
  }
  toggleInspectionMeasure() {
    if (this.view.phase !== 'inspecting' || this.view.busy) return;
    if (this.view.inspectionViews.picking) this.patchInspectionViews({ picking: false, notice: '' });
    (this.measurements ??= new InspectionMeasurement(this.host)).toggle();
    this.measurePointer = null;
    this.measureChanged();
  }
  setInspectionMeasureUnit(unit: MeasureUnit) {
    this.measurements?.setUnit(unit);
    this.measureChanged();
  }
  removeInspectionMeasure(id: number) {
    this.measurements?.remove(id);
    this.measureChanged();
  }
  private measureChanged() {
    this.patch({ inspectionMeasure: this.measurements?.state ?? initialMeasurement });
  }
  private snapInspectionMeasure(pointer: InspectionPointer) {
    const box = this.renderer.domElement.getBoundingClientRect();
    const x = pointer.x - box.left, y = pointer.y - box.top, { width, height } = box;
    if (x < 0 || y < 0 || x >= width || y >= height) return null;
    return this.inspectionSelection?.snap(
      { x, y, width, height, radius: pointer.touch ? snapRadius.touch : snapRadius.pointer },
      this.inspection.camera, this.inspectionSection?.plane,
    ) ?? null;
  }
  private markInspectionMeasure(pointer: InspectionPointer) {
    const tool = this.measurements;
    if (!tool?.state.active) return false;
    if (this.view.busy) return true;
    const hit = this.snapInspectionMeasure(pointer);
    if (hit) tool.mark(hit);
    // O encaixe é refeito no clique, mesmo que a câmera tenha se movido desde a prévia.
    this.measurePointer = pointer.touch ? null : pointer;
    tool.setPreview(pointer.touch ? null : hit);
    this.measureChanged();
    return true;
  }
  private drawInspectionMeasure() {
    const tool = this.measurements;
    if (!tool) return;
    if (this.view.phase !== 'inspecting') {
      this.measurePointer = this.lastMeasurePointer = null;
      this.measureDirty = true;
      tool.hide();
      return;
    }
    const camera = this.inspection.camera, cut = this.inspectionSection?.plane;
    if (tool.state.active) {
      const pointer = this.view.busy ? null : this.measurePointer;
      const matrix = this.measureMatrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      if (this.measureDirty || pointer !== this.lastMeasurePointer || !matrix.equals(this.lastMeasureMatrix)) {
        this.measureDirty = false;
        this.lastMeasurePointer = pointer;
        this.lastMeasureMatrix.copy(matrix);
        tool.setPreview(pointer ? this.snapInspectionMeasure(pointer) : null);
        this.measureChanged();
      }
    }
    const size = this.renderer.getSize(this.measureViewport);
    tool.draw(camera, size.x, size.y, cut);
  }
  captureInspectionView(): InspectionViewState | null {
    const selection = this.inspectionSelection;
    if (this.view.phase !== 'inspecting' || !selection) return null;
    const camera = this.inspection.snapshot();
    return camera ? {
      camera, section: this.inspectionSection?.snapshot() ?? null, visibility: selection.visibilitySnapshot(),
      filters: { ...this.view.inspectionIfcFilters }, style: this.view.inspectionStyle, opacity: this.view.inspectionOpacity,
    } : null;
  }
  private patchInspectionViews(fields: Partial<InspectionViewsState>) {
    const state = this.view.inspectionViews;
    if (Object.entries(fields).some(([key, value]) => value !== state[key as keyof InspectionViewsState]))
      this.patch({ inspectionViews: { ...state, ...fields } });
  }
  private inspectionViewScope() {
    return this.loaded && this.view.phase === 'inspecting' && !this.view.busy
      ? inspectionViewKey(this.loaded.asset.modelId, this.loaded.metres) : null;
  }
  toggleInspectionViews() {
    const scope = this.inspectionViewScope();
    if (!scope) return;
    const open = !this.view.inspectionViews.open;
    this.patchInspectionViews({
      open, picking: false, draftPoint: null, notice: '', error: '',
      items: open ? this.savedViews.read(scope) : this.view.inspectionViews.items,
    });
  }
  toggleInspectionNotePoint() {
    if (!this.inspectionViewScope()) return;
    const picking = !this.view.inspectionViews.picking;
    if (picking && this.measurements?.state.active) {
      this.measurements.toggle();
      this.measurePointer = null;
      this.measureChanged();
    }
    this.patchInspectionViews({ picking, notice: '', error: '' });
  }
  clearInspectionNotePoint() {
    if (this.inspectionViewScope())
      this.patchInspectionViews({ draftPoint: null, picking: false, notice: '', error: '' });
  }
  saveInspectionView(name: string, text: string) {
    const scope = this.inspectionViewScope(), snapshot = this.captureInspectionView();
    if (!scope || !snapshot) return false;
    const views = this.view.inspectionViews;
    const title = name.trim(), note = text.trim(), anchor = views.draftPoint ?? views.selection;
    if (!title || title.length > viewNameLimit || note.length > noteTextLimit) {
      this.patchInspectionViews({ notice: '', error: 'Informe um nome válido para a vista e confira o tamanho do apontamento.' });
      return false;
    }
    if (note && !anchor) {
      this.patchInspectionViews({ notice: '', error: 'Selecione uma peça ou marque um ponto 3D para ancorar o apontamento.' });
      return false;
    }
    const saved = this.savedViews.add(scope, title, snapshot, note && anchor ? { text: note, anchor } : null);
    if (!saved) {
      this.patchInspectionViews({ notice: '', error: 'Não foi possível salvar a vista no armazenamento deste navegador.' });
      return false;
    }
    this.patchInspectionViews({
      items: saved.items, active: saved.id, picking: false, draftPoint: null, notice: 'Vista salva neste dispositivo.', error: '',
    });
    return true;
  }
  restoreInspectionView(id: string) {
    const scope = this.inspectionViewScope(), selection = this.inspectionSelection;
    if (!scope || !selection) return;
    const items = this.savedViews.read(scope), item = items.find((view) => view.id === id);
    if (!item) {
      this.patchInspectionViews({ items, notice: '', error: 'Esta vista não está mais disponível.' });
      return;
    }
    const state = item.state, filters = this.view.inspectionIfc ? state.filters : allIfc;
    this.clearInspectionSelection();
    selection.restoreVisibilitySnapshot(state.visibility, this.inspectionIfcIds(filters));
    this.inspectionSection?.restore(state.section);
    this.inspection.restore(state.camera);
    const style = selection.setStyle(state.style) ? state.style : 'original';
    if (style !== state.style) selection.setStyle(style);
    const opacity = selection.setOpacity(state.opacity);
    this.measureDirty = true;
    const map = this.view.minimap;
    if (filters.floor !== 'unassigned' && map.data?.layers.some(({ key }) => key === filters.floor))
      this.patchMinimap({ layer: filters.floor, target: null });
    this.patch({
      inspectionPreset: this.inspection.preset,
      inspectionSection: this.inspectionSection?.controls() ?? null,
      inspectionVisibility: selection.visibility,
      inspectionIfcFilters: filters, inspectionIfcNotice: '',
      inspectionStyle: style, inspectionOpacity: opacity,
    });
    this.patchInspectionViews({ items, active: id, picking: false, draftPoint: null, notice: 'Vista restaurada.', error: '' });
  }
  renameInspectionView(id: string, name: string) {
    const scope = this.inspectionViewScope();
    if (!scope) return false;
    const title = name.trim();
    const items = title && title.length <= viewNameLimit ? this.savedViews.rename(scope, id, title) : null;
    if (!items) {
      this.patchInspectionViews({ notice: '', error: title ? 'Não foi possível renomear a vista.' : 'Informe o novo nome da vista.' });
      return false;
    }
    this.patchInspectionViews({ items, notice: 'Vista renomeada.', error: '' });
    return true;
  }
  removeInspectionView(id: string) {
    const scope = this.inspectionViewScope();
    if (!scope) return;
    const items = this.savedViews.remove(scope, id);
    if (!items) {
      this.patchInspectionViews({ notice: '', error: 'Não foi possível excluir a vista.' });
      return;
    }
    this.patchInspectionViews({
      items, active: this.view.inspectionViews.active === id ? null : this.view.inspectionViews.active,
      notice: 'Vista excluída.', error: '',
    });
  }
  private activeInspectionNote() {
    const { active, items } = this.view.inspectionViews;
    return active ? items.find((item) => item.id === active)?.note : undefined;
  }
  selectInspectionNotePiece() {
    if (!this.inspectionViewScope()) return;
    const note = this.activeInspectionNote(), selection = this.inspectionSelection;
    if (!selection || note?.anchor.kind !== 'ifc') return;
    const { globalId, point } = note.anchor;
    const row = this.view.inspectionIfc?.elements.find((item) => item.globalId === globalId);
    const piece = row && selection.ifcPiece(row.expressId);
    if (!piece || !selection.allows(piece)) {
      this.patchInspectionViews({ notice: '', error: 'A peça anotada não está visível nesta vista.' });
      return;
    }
    void this.showInspectionPiece(piece, false, new T.Vector3().fromArray(point));
    this.patchInspectionViews({ notice: '', error: '' });
  }
  private drawInspectionNote() {
    const marker = this.noteMarker, state = this.view.inspectionViews, note = this.activeInspectionNote();
    const anchor = state.draftPoint ?? note?.anchor;
    if (this.view.phase !== 'inspecting' || !anchor) {
      marker.hidden = true;
      return;
    }
    const point = this.notePoint.fromArray(anchor.point), plane = this.inspectionSection?.plane;
    if (plane && plane.distanceToPoint(point) < -1e-6) { marker.hidden = true; return; }
    if (anchor.kind === 'ifc') {
      if (this.notePiece?.globalId !== anchor.globalId) {
        const id = this.view.inspectionIfc?.elements.find((item) => item.globalId === anchor.globalId)?.expressId;
        this.notePiece = { globalId: anchor.globalId, part: id === undefined ? null : this.inspectionSelection?.ifcPiece(id) ?? null };
      }
      const piece = this.notePiece.part;
      if (piece && !this.inspectionSelection?.allows(piece)) { marker.hidden = true; return; }
    }
    point.project(this.inspection.camera);
    if (!Number.isFinite(point.z) || Math.abs(point.z) > 1 || Math.abs(point.x) > 1 || Math.abs(point.y) > 1) {
      marker.hidden = true;
      return;
    }
    marker.hidden = false;
    marker.dataset.anchor = anchor.kind;
    marker.style.left = (point.x + 1) * 50 + '%';
    marker.style.top = (1 - point.y) * 50 + '%';
    const label = state.draftPoint ? 'Ponto marcado' : 'Apontamento';
    if (marker.textContent !== label) marker.textContent = label;
  }
  setInspectionSection(axis: SectionAxis) {
    if (this.view.phase !== 'inspecting') return;
    this.inspectionSection?.select(axis);
    this.updateInspectionSection();
  }
  moveInspectionSection(step: number) {
    if (this.view.phase !== 'inspecting') return;
    this.inspectionSection?.move(step);
    this.updateInspectionSection();
  }
  invertInspectionSection() {
    if (this.view.phase !== 'inspecting') return;
    this.inspectionSection?.invert();
    this.updateInspectionSection();
  }
  clearInspectionSection() {
    if (this.view.phase !== 'inspecting') return;
    this.inspectionSection?.clear();
    this.updateInspectionSection();
  }
  private updateInspectionSection() {
    this.measureDirty = true;
    const section = this.inspectionSection;
    if (this.inspectionBounds && section && !section.mayShow(this.inspectionBounds))
      this.clearInspectionSelection();
    this.patch({ inspectionSection: section?.controls() ?? null });
  }
  toggleInspectionIfc() {
    if (!this.view.inspectionIfc || this.view.phase !== 'inspecting' || this.view.busy) return;
    this.patch({ inspectionIfcOpen: !this.view.inspectionIfcOpen, inspectionIfcNotice: '' });
  }
  private inspectionIfcIds(filters: IfcFilters) {
    const index = this.view.inspectionIfc;
    return index && ifcFilterActive(filters)
      ? new Set(index.elements.filter((element) => ifcMatches(element, filters)).map((element) => element.expressId))
      : undefined;
  }
  filterInspectionIfc(filters: IfcFilters) {
    const { inspectionIfc: index, phase, busy } = this.view;
    const selection = this.inspectionSelection;
    if (!index || !selection || phase !== 'inspecting' || busy) return;
    selection.filterIfc(this.inspectionIfcIds(filters));
    const map = this.view.minimap;
    if (filters.floor !== this.view.inspectionIfcFilters.floor && map.layer !== filters.floor &&
        filters.floor !== 'unassigned' && map.data?.layers.some(({ key }) => key === filters.floor))
      this.patchMinimap({ layer: filters.floor, target: null });
    this.measureDirty = true;
    if (this.inspectionTarget && !selection.allows(this.inspectionTarget)) this.clearInspectionSelection();
    this.patch({ inspectionIfcFilters: filters, inspectionIfcNotice: '', error: '' });
  }
  selectInspectionIfc(expressId: number) {
    const piece = this.inspectionSelection?.ifcPiece(expressId);
    if (!piece || this.view.phase !== 'inspecting' || this.view.busy) return;
    if (!this.inspectionSelection?.allows(piece)) {
      this.patch({ inspectionIfcNotice: 'A peça está oculta. Confira o isolamento e a visibilidade.' });
      return;
    }
    void this.showInspectionPiece(piece, true);
  }
  playFromInspectionStorey() {
    const { phase, inspectionIfc, inspectionIfcFilters } = this.view;
    const id = inspectionIfcFilters.floor;
    if (phase === 'inspecting' && typeof id === 'number' &&
        inspectionIfc?.storeys.some(({ expressId }) => expressId === id))
      return this.play('tour', id);
  }
  private pickInspection(x: number, y: number) {
    const selection = this.inspectionSelection;
    if (this.view.phase !== 'inspecting' || !selection) return;
    const target = selection.pickSurface(x, y, this.inspection.camera, this.inspectionSection?.plane);
    if (this.view.inspectionViews.picking) {
      if (target) this.patchInspectionViews({
        draftPoint: { kind: 'point', point: target.hit.point.toArray() },
        picking: false, notice: '', error: '',
      });
      else this.patchInspectionViews({ notice: '', error: 'Clique em uma superfície visível para marcar o ponto 3D.' });
      return;
    }
    if (!target) {
      this.clearInspectionSelection();
      return;
    }
    void this.showInspectionPiece(target.piece, false, target.hit.point);
  }
  private setNoteSelection(piece: InspectionPiece, point?: T.Vector3) {
    const bounds = this.inspectionBounds;
    if (!bounds) return;
    const anchor = point?.clone() ?? bounds.getCenter(new T.Vector3()), plane = this.inspectionSection?.plane;
    if (!point && plane && plane.distanceToPoint(anchor) < 0) plane.projectPoint(anchor, anchor);
    const expressId = piece.format === 'IFC' ? piece.expressId : undefined;
    const globalId = expressId === undefined ? null
      : this.view.inspectionIfc?.elements.find((element) => element.expressId === expressId)?.globalId;
    this.patchInspectionViews({ selection: globalId ? { kind: 'ifc', globalId, point: anchor.toArray() }
      : { kind: 'point', point: anchor.toArray() }, error: '' });
  }
  private async showInspectionPiece(piece: InspectionPiece, frame = false, point?: T.Vector3) {
    const selection = this.inspectionSelection;
    if (!selection) return;
    const selected = this.view.inspectionPiece;
    if (piece.format === 'IFC' && selected?.format === 'IFC' &&
        piece.expressId === selected.expressId && selected.status !== 'unavailable') {
      if (point) this.setNoteSelection(piece, point);
      if (frame) this.frameInspection(true);
      return;
    }
    const version = ++this.inspectionVersion;
    const bounds = selection.show(piece);
    if (bounds.isEmpty()) {
      this.clearInspectionSelection();
      return;
    }
    if (this.inspectionSection && !this.inspectionSection.mayShow(bounds)) {
      this.clearInspectionSelection();
      this.patch({ inspectionIfcNotice: 'A peça ficou fora do plano de corte atual.' });
      return;
    }
    this.inspectionTarget = piece;
    this.inspectionBounds = bounds;
    this.setNoteSelection(piece, point);
    if (frame) this.inspection.fit(bounds);
    if (this.view.inspectionIfcNotice) this.patch({ inspectionIfcNotice: '' });
    if (piece.format === 'GLB') {
      this.patch({ inspectionPiece: { format: 'GLB', name: piece.name, instanceId: piece.instanceId } });
      return;
    }
    const key = { format: 'IFC' as const, expressId: piece.expressId };
    this.patch({ inspectionPiece: { ...key, status: 'loading' } });
    try {
      const source = this.loaded?.asset.sourceFile;
      if (!source) throw Error('O arquivo IFC não está disponível.');
      const details = await (this.inspectionDetails ??= new IfcDetailsReader(source)).get(piece.expressId);
      if (version === this.inspectionVersion) {
        const index = this.view.inspectionIfc;
        const element = index?.elements.find(({ expressId }) => expressId === piece.expressId);
        const storey = index?.storeys.find(({ expressId }) => expressId === element?.storeyId);
        this.patch({ inspectionPiece: {
          ...key, status: 'ready', details: element ? { ...details, storey: storey?.name ?? null } : details,
        } });
      }
    } catch {
      if (version === this.inspectionVersion)
        this.patch({ inspectionPiece: { ...key, status: 'unavailable' } });
    }
  }
  clearInspectionSelection() {
    this.inspectionVersion++;
    this.inspectionSelection?.clear();
    this.inspectionTarget = undefined;
    this.inspectionBounds = undefined;
    this.patchInspectionViews({ selection: null });
    this.patch({ inspectionPiece: null });
  }
  hideInspectionPiece() {
    const selection = this.inspectionSelection, part = this.inspectionTarget;
    if (this.view.phase !== 'inspecting' || !selection || !part) return;
    selection.hide(part);
    this.measureDirty = true;
    this.clearInspectionSelection();
    this.patch({ inspectionVisibility: selection.visibility, inspectionIfcNotice: '' });
  }
  isolateInspectionPiece() {
    const selection = this.inspectionSelection, part = this.inspectionTarget;
    if (this.view.phase !== 'inspecting' || !selection || !part) return;
    selection.isolate(part);
    this.measureDirty = true;
    this.inspection.fit(this.inspectionBounds);
    this.patch({ inspectionVisibility: selection.visibility, inspectionIfcNotice: '' });
  }
  restoreInspectionVisibility() {
    const selection = this.inspectionSelection;
    if (this.view.phase !== 'inspecting' || !selection) return;
    const isolated = selection.visibility === 'isolated';
    selection.restoreVisibility();
    this.measureDirty = true;
    if (isolated) this.inspection.fit();
    this.patch({ inspectionVisibility: selection.visibility, inspectionIfcNotice: '' });
  }
  frameInspection(selection = false) {
    if (this.view.phase !== 'inspecting' || (selection && !this.inspectionBounds)) return;
    this.inspection.fit(selection ? this.inspectionBounds : undefined);
  }
  leaveInspection() {
    if (this.view.phase !== 'inspecting' || this.preparing) return;
    if (this.view.inspectionEntry === 'model') {
      this.menu();
      return;
    }
    this.closeInspection();
    this.enter();
  }
  private patchMinimap(fields: Partial<MinimapState>) {
    const state = this.view.minimap;
    if (Object.entries(fields).some(([key, value]) => value !== state[key as keyof MinimapState]))
      this.patch({ minimap: { ...state, ...fields } });
  }
  private resetMinimap() {
    this.minimapBuild++;
    this.nextMapSample = 0;
    this.patch({ minimap: initialMinimap });
  }
  toggleMinimap() {
    if (this.view.tutorial || !this.loaded || this.view.busy || (this.view.phase !== 'inspecting' && this.view.phase !== 'playing')) return;
    const open = !this.view.minimap.open;
    this.patchMinimap({ open });
    if (!open) return;
    if (this.view.minimap.data) this.sampleMinimap(true);
    else void this.loadMinimap();
  }
  private async loadMinimap() {
    const model = this.loaded, map = this.view.minimap;
    if (!model || !map.open || map.data || map.busy) return;
    const build = ++this.minimapBuild;
    this.patchMinimap({ busy: true, error: '' });
    await afterPaint();
    if (this.disposed || this.minimapBuild !== build || this.loaded !== model) return;
    if (!this.view.minimap.open) {
      this.patchMinimap({ busy: false });
      return;
    }
    try {
      const data = buildMinimap(model);
      const selected = this.view.inspectionIfcFilters.floor;
      const available = (layer: MinimapKey | 'unassigned') => data.layers.some(({ key }) => key === layer);
      const layer = typeof selected === 'number' && available(selected) ? selected
        : map.layer !== 'all' && available(map.layer) ? map.layer : data.layers[1]?.key ?? 'all';
      this.patchMinimap({ data, layer, busy: false });
      this.sampleMinimap(true);
    } catch {
      this.patchMinimap({ busy: false, error: 'Não foi possível desenhar o minimapa deste modelo.' });
    }
  }
  private invalidateMinimap() {
    if (!this.view.minimap.open && !this.view.minimap.data) return;
    this.minimapBuild++;
    this.patchMinimap({ busy: false, data: null, target: null });
    if (this.view.minimap.open) void this.loadMinimap();
  }
  private sampleMinimap(force = false) {
    const map = this.view.minimap;
    const actor = this.player;
    if (!map.open || !map.data || !actor || (!force && this.clock < this.nextMapSample)) return;
    if (this.view.phase !== 'playing' && this.view.inspectionEntry !== 'walk') return;
    this.nextMapSample = this.clock + 0.085;
    const drone = actor.scout.active;
    const p = drone ? actor.scout.position : actor.feet;
    const degrees = T.MathUtils.radToDeg(drone ? actor.scout.yaw : actor.yaw);
    const centimetres = (m: number) => Math.round(m * 100) / 100;
    const track: MinimapTrack = {
      x: centimetres(p.x), y: centimetres(p.y), z: centimetres(p.z),
      bearing: Math.round(T.MathUtils.euclideanModulo(degrees, 360) * 2) / 2 % 360,
      kind: drone ? 'drone' : 'pilot',
      layer: activeMapLayer(map.data.layers, p.y, map.track?.kind === (drone ? 'drone' : 'pilot') ? map.track.layer : undefined),
    };
    const changed = Object.entries(track).some(([key, value]) => map.track?.[key as keyof MinimapTrack] !== value);
    this.patchMinimap({
      layer: this.view.phase === 'playing' ? track.layer : map.layer,
      track: changed ? track : map.track,
    });
  }
  selectMinimapLayer(layer: MinimapKey) {
    if (this.view.phase !== 'inspecting' || this.view.busy || !this.view.minimap.data?.layers.some((l) => l.key === layer)) return;
    this.patchMinimap({ layer, target: null });
    this.patch({ error: '' });
  }
  markMinimapPoint(point: MapPoint) {
    if (this.view.phase !== 'inspecting' || this.view.busy || !this.view.minimap.data ||
        !Number.isFinite(point.x) || !Number.isFinite(point.z)) return;
    this.patchMinimap({ target: point });
    this.patch({ error: '' });
  }
  frameMinimapLayer() {
    if (this.view.phase !== 'inspecting' || this.view.busy) return;
    const map = this.view.minimap, layer = map.data?.layers.find((item) => item.key === map.layer);
    if (!layer) return;
    if (this.view.inspectionIfc && this.view.inspectionIfcFilters.floor !== layer.key)
      this.filterInspectionIfc({ floor: layer.key, category: null });
    this.setInspectionPreset('plan');
    this.inspection.fit(layer.bounds);
  }
  startMinimapWalk() {
    const map = this.view.minimap;
    if (this.view.phase !== 'inspecting' || !map.target || !map.data) return;
    void this.play('tour', typeof map.layer === 'number' ? map.layer : undefined, map.target);
  }
  private closeInspection() {
    const original = this.inspectionActors;
    if (!this.inspectionSelection) return;
    this.firstInspectionFrame = false;
    this.inspection.close();
    this.clearInspectionSelection();
    this.inspectionSelection?.dispose();
    this.measurements?.dispose();
    this.measurements = undefined;
    this.measurePointer = this.lastMeasurePointer = null;
    this.measureDirty = true;
    this.inspectionDetails?.dispose();
    this.inspectionActors = this.inspectionSelection = this.inspectionDetails = undefined;
    this.inspectionSection = undefined;
    this.noteMarker.hidden = true;
    this.notePiece = undefined;
    this.patchMinimap({ target: null });
    this.patch({
      inspectionVisibility: 'all', inspectionSection: null, inspectionSectionAxes: [],
      inspectionStyle: 'original', inspectionOpacity: inspectionOpacity.initial,
      inspectionMeasure: initialMeasurement,
      inspectionViews: initialInspectionViews,
      inspectionIfc: null, inspectionIfcOpen: false, inspectionIfcFilters: allIfc, inspectionIfcNotice: '',
    });
    this.stage.setInspection(false);
    if (this.player && original) {
      this.player.actor.root.visible = original.pilot;
      this.player.actor.scout.root.visible = original.drone;
    }
  }
  menu() {
    this.closeInspection();
    this.finishAttempt('interrompida');
    const fromTutorial = this.view.tutorial !== null;
    if (fromTutorial) this.releaseLevel();
    this.input.clear();
    this.player?.scout.recall();
    this.audio.thruster(false);
    this.patch({
      phase: 'menu',
      ...(fromTutorial ? { tutorial: null, gameReady: false, total: 0, complete: 0, tool: null, ledge: null } : {}),
      record: fromTutorial ? this.view.record : this.courseRecord(),
      flying: false,
      aim: false,
      target: false,
      hint: '',
      error: '',
    });
    if (document.pointerLockElement === this.renderer.domElement) document.exitPointerLock();
    this.orbit = 0.72;
    this.elevation = 0.37;
    this.framing = 1;
    this.preview();
  }
  back() {
    const close = document.querySelector<HTMLButtonElement>('button[data-back]');
    if (close) {
      close.click();
      return;
    }
    if (this.view.phase === 'playing') this.pause();
    else if (this.view.phase === 'paused') this.resume();
    else if (this.view.phase === 'inspecting') {
      if (this.view.inspectionViews.picking) this.toggleInspectionNotePoint();
      else if (this.measurements?.cancel()) {
        this.measurePointer = null;
        this.measureChanged();
      } else if (this.view.minimap.open) this.toggleMinimap();
      else if (this.view.inspectionPiece) this.clearInspectionSelection();
      else this.leaveInspection();
    }
    else if (this.view.phase === 'placing' || this.view.phase === 'won' || this.view.phase === 'lost' || this.view.phase === 'tutorial-complete')
      this.menu();
  }
  pickSpawn() {
    if (this.view.phase !== 'menu' || !this.loaded) return;
    this.input.clear();
    this.orbit = 0.54;
    this.elevation = 0.88;
    this.framing = 0.93;
    this.patch({ phase: 'placing', error: '', hint: '' });
    this.preview();
  }
  private place(x: number, y: number) {
    const scene = this.loaded, level = this.level, runtime = this.runtime;
    if (!scene || this.view.phase !== 'placing') return;
    this.camera.updateMatrixWorld();
    const ray = new T.Raycaster();
    ray.setFromCamera(new T.Vector2(x, y), this.camera);
    ray.far = this.camera.far;
    let point: T.Vector3 | null;
    if (level && runtime) {
      const r = new runtime.Rapier.Ray(ray.ray.origin, ray.ray.direction);
      const hit = level.terrain.castRayAndGetNormal(r, ray.far, true);
      point = hit && hit.normal.y > 0.63
        ? runtime.safeFloor(level.world, ray.ray.at(hit.timeOfImpact, new T.Vector3()), level.terrain)
        : null;
    } else point = scene.floorCandidate(ray);
    if (!point) {
      this.hint('Escolha a face superior de uma laje com espaço livre.');
      return;
    }
    if (!level || !runtime) {
      this.preferredSpawn = point;
      this.menu();
      this.hint('Ponto marcado. O espaço para caminhar será conferido ao iniciar.');
      return;
    }
    this.updateLevelSpawn(level, runtime, point);
    this.menu();
    this.hint('Ponto de partida definido.');
  }
  private updateLevelSpawn(level: Level, runtime: PlayRuntime, point: T.Vector3) {
    runtime.setLevelSpawn(level, point);
    if (!level.authored) {
      this.mission?.dispose();
      this.mission = new runtime.Mission(level, this.audio, (s) => this.hint(s));
      this.stage.scene.add(this.mission.root);
      this.patch({
        total: this.mission.beacons.length,
        mode: this.mission.beacons.length ? this.view.mode : 'tour',
      });
    }
  }
  respawn() {
    if (!this.player || this.view.phase !== 'paused') return;
    this.player.reset(true);
    this.enter();
    this.hint('De volta ao ponto de retorno.');
  }
  private hint(s: string) {
    this.hintUntil = this.clock + 3.6;
    this.patch({ hint: s });
  }
  private preview() {
    if (!this.loaded) return;
    this.player?.hide();
    this.mission?.showObjectives(this.view.mode === 'game');
    const own = this.loaded.asset.original,
      placing = this.view.phase === 'placing',
      box = this.loaded.box;
    const size = box.getSize(this.dir),
      aspect = this.camera.aspect;
    const fov = own ? 40 : 45;
    this.camera.fov = fov;
    const span = Math.max(size.x, size.z, size.y * 1.12, 2);
    let distance;
    if (own && !placing) {
      distance = 49.8 * Math.max(1, 1.52 / aspect);
      this.anchor.set(-0.1, 5.9, 1.3);
    } else {
      distance = span * 1.52 * Math.max(1, 1.2 / aspect);
      box.getCenter(this.anchor);
    }
    distance *= this.framing;
    if (placing || aspect < 0.91) this.camera.clearViewOffset();
    else {
      const w = this.host.clientWidth,
        h = this.host.clientHeight;
      this.camera.setViewOffset(w, h, -w * (aspect > 1.26 ? 0.165 : 0.11), 0, w, h);
    }
    this.camera.position
      .set(
        Math.sin(this.orbit) * Math.cos(this.elevation),
        Math.sin(this.elevation),
        Math.cos(this.orbit) * Math.cos(this.elevation),
      )
      .multiplyScalar(distance)
      .add(this.anchor);
    this.camera.far = Math.max(800, distance + span * 3);
    this.camera.lookAt(this.anchor);
    this.camera.updateProjectionMatrix();
    this.camera.updateMatrixWorld();
  }
  private guide() {
    const el = this.marker;
    if (this.view.tutorial) {
      const step = this.view.tutorial;
      const goal = step !== 'complete' && this.view.phase === 'playing' && this.level?.practice?.goals[step];
      el.hidden = true;
      if (!goal) return;
      const p = this.markerPoint.copy(goal.point).applyMatrix4(this.camera.matrixWorldInverse);
      if (p.z >= -this.camera.near) return;
      p.applyMatrix4(this.camera.projectionMatrix);
      if (p.z > 1 || Math.abs(p.x) > 0.9 || Math.abs(p.y) > 0.88) return;
      el.classList.remove('scanned');
      el.style.left = (50 + p.x * 50) + '%';
      el.style.top = (50 - p.y * 50) + '%';
      const span = el.lastElementChild!;
      if (span.textContent !== goal.label) span.textContent = goal.label;
      el.hidden = false;
      return;
    }
    if (
      this.view.phase !== 'playing' ||
      this.view.mode !== 'game' ||
      !this.mission ||
      !this.player
    ) {
      el.hidden = true;
      return;
    }
    const pos = this.player.scout.active ? this.player.scout.position : this.player.feet;
    const scanned = this.mission.scannedRelay;
    const index = scanned >= 0 ? scanned : this.mission.nearestRelay(pos);
    if (index < 0) {
      el.hidden = true;
      return;
    }
    const location = this.mission.beacons[index].art.root.position;
    const distance = Math.round(pos.distanceTo(location)) + ' m';
    const p = this.markerPoint.copy(location);
    p.y += 2.12;
    p.applyMatrix4(this.camera.matrixWorldInverse);
    const behind = p.z >= -this.camera.near;
    const side = p.x < 0 ? 'esquerda' : 'direita';
    p.applyMatrix4(this.camera.projectionMatrix);
    const outside = behind || p.z > 1 || Math.abs(p.x) > 0.95 || Math.abs(p.y) > 0.88;
    if (outside && scanned < 0) {
      el.hidden = true;
      return;
    }
    el.hidden = false;
    el.classList.toggle('scanned', scanned >= 0);
    let text = distance;
    if (scanned >= 0) {
      let direction = '';
      if (outside) {
        if (behind) direction = ' · atrás';
        else if (Math.abs(p.x) > 0.95) direction = ' · ' + side;
        else direction = p.y > 0 ? ' · olhe para cima' : ' · olhe para baixo';
      }
      text = 'Relé ' + (index + 1) + ' · ' + distance + ' · ' +
        this.runtime!.scanElevation(location.y - this.player.feet.y) + direction;
    }
    const x = outside ? 50 : 50 + p.x * 50;
    // Mantém a legenda inteira dentro da tela quando o alvo se aproxima da borda.
    el.style.left = scanned >= 0 ? 'clamp(min(10rem, 48%), ' + x + '%, max(52%, calc(100% - 10rem)))' : x + '%';
    el.style.top = (outside ? 27 : 50 - p.y * 50) + '%';
    const span = el.lastElementChild!;
    if (span.textContent !== text) span.textContent = text;
  }
  private cancelCut() {
    this.input.cut.cancel();
    this.ring.visible = false;
    this.patch({ largeCut: false });
  }
  private aimCutter(level: Level, player: Player, now: number) {
    const { Rapier } = this.runtime!;
    const released = this.input.cut.takeReleased();
    const size = released ?? this.input.cut.sizeAt(now);
    const ray = this.cutRay;
    ray.origin.copy(this.camera.position);
    this.camera.getWorldDirection(ray.direction);
    const distance = level.terrain.castRay(new Rapier.Ray(ray.origin, ray.direction), 18, false);
    let target = findCutTarget(level.cuttable, ray, distance);
    if (target) {
      this.chest.copy(player.feet);
      this.chest.y += 1.2;
      const line = this.dir.subVectors(target.point, this.chest);
      const reach = line.length();
      const block = level.terrain.castRay(new Rapier.Ray(this.chest, line.normalize()), reach, false);
      if (reach > 12 || (block >= 0 && block < reach - 0.04)) target = null;
    }
    player.setSight(target?.point ?? null);
    const large = size === 'pilot';
    const metered = large && this.view.mode === 'game';
    const empty = metered && !this.view.largeCharges;
    this.patch({ largeCut: large });
    this.ring.visible = !!target;
    if (target) {
      this.ring.position.copy(target.point).addScaledVector(target.normal, 0.012);
      this.ring.quaternion.setFromUnitVectors(T.Object3D.DEFAULT_UP, target.normal);
      this.ring.rotateX(-Math.PI / 2);
      this.ring.scale.setScalar(cutRadii[size]);
      this.ring.material.color.setHex(empty ? 0xff806e : large ? 0xffc16b : 0x75ffe4);
      if (player.weaponRaised) player.actor.pointEmitter(target.point);
    }
    if (released) {
      if (!target) this.hint('Aproxime-se e mire em uma face recortável.');
      else if (empty) this.hint('As duas cargas grandes desta tentativa já foram usadas.');
      else {
        try {
          if (level.cut(target, size)) {
            this.invalidateMinimap();
            if (metered) this.patch({ largeCharges: this.view.largeCharges - 1 });
            this.nextDamageCheck = 0;
            this.audio.play('relay');
            this.hint(large ? 'Passagem para o personagem aberta.' : 'Passagem para o drone aberta.');
          } else this.hint('O recorte não removeu material.');
        } catch {
          this.hint('Esta geometria não permite concluir o recorte.');
        }
      }
    }
    return !!target && !empty;
  }
  private renderInspection() {
    const { renderer, stage, inspection } = this;
    const planes = this.inspectionSection?.planes;
    const previous = renderer.clippingPlanes, shadows = stage.sun.castShadow;
    if (planes?.length) renderer.clippingPlanes = planes;
    // Uma sombra opaca pode esconder a geometria revelada pelo corte ou pela transparência.
    if (planes?.length || (this.view.inspectionStyle === 'transparent' &&
        this.view.inspectionOpacity < inspectionOpacity.max)) stage.sun.castShadow = false;
    try {
      this.inspectionSelection?.withAppearance(() => renderer.render(stage.scene, inspection.camera));
    } finally {
      renderer.clippingPlanes = previous;
      stage.sun.castShadow = shadows;
    }
  }
  private frame = (now: number) => {
    if (this.disposed) return;
    this.raf = requestAnimationFrame(this.frame);
    const dt = Math.min(0.1, Math.max(0, (now - (this.prior || now)) / 1000));
    this.prior = now;
    this.clock += dt;
    this.input.poll(dt, this.clock);
    if (this.view.hint && this.clock > this.hintUntil) this.patch({ hint: '' });
    const level = this.level,
      player = this.player,
      mission = this.mission,
      runtime = this.runtime;
    const phase = this.view.phase;
    if (phase === 'pilots') {
      if (this.pilotPane) this.studio?.render(this.renderer, this.pilotPane, dt, this.clock);
      return;
    }
    if (this.inspectionSelection && (phase === 'inspecting' || phase === 'import')) {
      this.renderInspection();
      this.drawInspectionMeasure();
      this.drawInspectionNote();
      if (this.firstInspectionFrame && phase === 'inspecting') {
        this.firstInspectionFrame = false;
        performance.mark('explorastruct:inspection-first-frame');
        performance.measure(
          'explorastruct:time-to-inspection', 'explorastruct:inspection-requested', 'explorastruct:inspection-first-frame',
        );
      }
      return;
    }
    if (!this.loaded) return;
    if (phase === 'playing' && level && player && mission && runtime) {
      const { FIXED } = runtime;
      const drone = player.scout;
      const practice = level.practice;
      const game = !practice && this.view.mode === 'game';
      if (practice) this.patch({ tutorialPad: this.input.padActive });
      if (this.input.toggleDrone) {
        this.input.toggleDrone = false;
        if (!mission.complete && !player.ledgeState && (!practice || this.view.tutorial === 'launch' || this.view.tutorial === 'recall')) {
          const action = this.toggleFlight(player);
          if (practice && action) this.advanceTutorial(action);
        }
      }
      const selection = this.input.selectTool;
      this.input.selectTool = null;
      if (!practice && selection && !drone.active && !player.ledgeState) {
        this.cancelCut();
        this.input.handOver();
        player.setSight(null);
        player.armed = true;
        this.patch({ tool: selection });
      }
      if (drone.active && this.input.dash) {
        this.input.dash = false;
        if (game) mission.scan(drone.position);
      }
      if (drone.active) drone.look(this.input);
      else player.look(this.input, dt);
      this.debt += dt;
      const deathY = level.original ? -3.3 : level.box.min.y - 2.2;
      while (this.debt >= FIXED) {
        if (drone.active) drone.step(FIXED, this.input);
        const holding = !!player.ledgeState;
        const action = player.step(FIXED, drone.active ? undefined : this.input);
        if (practice) this.tutorialMovement(practice, player, action);
        if (game && !mission.complete) mission.step(FIXED, player);
        if (holding !== !!player.ledgeState) {
          this.cancelCut();
          this.input.handOver();
        }
        if (player.feet.y < deathY || practice?.offPier(player.feet)) {
          this.cancelCut();
          this.input.handOver();
          mission.revive(player);
          if (practice) {
            this.tutorialJumped = false;
            this.advanceTutorial('fall');
          }
          this.hint('De volta ao ponto de retorno.');
        } else if (drone.active && drone.position.y < deathY) {
          drone.recall();
          if (practice) this.advanceTutorial('drone-lost');
          this.hint('Drone recuperado. Você voltou ao personagem.');
        }
        if (this.view.flying && !drone.active) {
          this.input.handOver();
          this.patch({ flying: false });
        }
        this.debt -= FIXED;
        this.elapsed += FIXED;
      }
      if (drone.active) {
        player.pose(this.debt / FIXED, dt, this.elapsed);
        drone.frame(this.camera, this.debt / FIXED, dt, this.elapsed);
      } else player.frame(this.camera, this.debt / FIXED, dt, this.elapsed);
      this.sampleMinimap();
      this.audio.thruster(drone.active && drone.thrusting);
      let target = false;
      if (!drone.active && !player.ledgeState && !mission.complete && player.armed) {
        target = this.view.tool === 'cutter'
          ? this.aimCutter(level, player, now)
          : mission.aim(this.camera, player, this.input.fire);
      }
      const objectivesMet = game && mission.complete;
      const relayActivated = game && mission.count > this.view.complete;
      if (objectivesMet && relayActivated) this.runClock.stop(now);
      const time = this.runClock.time(now);
      mission.frame(this.elapsed, dt);
      const airPhase = game && !mission.complete ? mission.flyer?.phase : null;
      this.patch({
        hearts: mission.hearts,
        complete: mission.count,
        time: objectivesMet ? time : Math.floor(time / 10) * 10,
        splits: relayActivated ? [...this.view.splits, time] : this.view.splits,
        airAlert: airPhase === 'warning' || airPhase === 'turn' ? airPhase : null,
        ledge: player.ledgeState,
        aim: !drone.active && player.aiming,
        flightHeight: drone.active ? Math.round(drone.relativeHeight * 10) / 10 : 0,
        flightState: drone.thrusting ? 'thrust' : drone.grounded ? 'landed' : 'coast',
        target,
      });
      const lastRelayActivated = objectivesMet && this.winAt === 0;
      if (objectivesMet) this.winAt += dt;
      const victory = objectivesMet && this.winAt > 0.46;
      if (practice && mission.complete) this.advanceTutorial('relay-activated');
      if (!practice && (this.clock >= this.nextDamageCheck || lastRelayActivated || victory)) {
        this.nextDamageCheck = this.clock + 0.5;
        this.checkResult(victory);
      }
    } else if (phase === 'menu' || phase === 'placing') {
      if (phase === 'placing') {
        this.orbit += this.input.lookX;
        this.elevation = T.MathUtils.clamp(this.elevation - this.input.lookY, 0.08, 1.48);
        this.framing = T.MathUtils.clamp(this.framing * Math.exp(this.input.zoom), 0.18, 3);
        this.input.lookX = this.input.lookY = this.input.zoom = 0;
      } else this.orbit += dt * 0.013;
      this.preview();
      mission?.frame(this.clock, dt);
    }
    this.guide();
    this.stage.animate(this.clock, this.camera);
    this.renderer.render(this.stage.scene, this.camera);
  };
  dispose() {
    window.removeEventListener('pagehide', this.onPageHide);
    this.finishAttempt('interrompida');
    this.disposed = true;
    this.preparing?.abort();
    this.discardImport();
    cancelAnimationFrame(this.raf);
    this.input.dispose();
    this.disposeStudio();
    this.observer.disconnect();
    this.releaseModel();
    disposeDecoders();
    this.audio.dispose();
    releaseObject(this.stage.scene);
    this.stage.sun.shadow.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
    this.noteMarker.remove();
  }
}
