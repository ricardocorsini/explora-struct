import * as T from 'three';
import R from '@dimforge/rapier3d-compat';
import { readAttempts, resolveOutcome, saveAttempt, type Attempt } from './attempts';
import { Scenery } from './scenery';
import { Input } from './input';
import { cutRadii, findCutTarget, largeCharges, previewRing } from './cutter';
import { Player } from './player';
import { Mission, scanElevation } from './mission';
import { AudioFX } from './audio';
import { buildLevel, initEngines, FIXED, safeFloor, setLevelSpawn, type Level } from './level';
import { prepareModel, disposeDecoders, IfcDetailsReader, type PreparedModel } from '../import/model';
import { metresPerUnit, modelFormat, type UnitChoice } from '../import/units';
import { initialView, type Mode, type View } from './types';
import { AttemptClock, ChallengeRecords, courseKey } from './records';
import { PilotStudio } from './pilot-studio';
import { readPilot, type PilotId } from './pilots';
import { releaseObject } from './art';
import { InspectionCamera, type InspectionPreset } from './inspection-camera';
import { InspectionSelection, type InspectionPiece } from './inspection-selection';

export class Game {
  private view: View = { ...initialView };
  private renderer: T.WebGLRenderer;
  private stage = new Scenery();
  private camera = new T.PerspectiveCamera(44, 1, 0.055, 1100);
  private inspection: InspectionCamera;
  private inspectionActors?: { pilot: boolean; drone: boolean };
  private inspectionSelection?: InspectionSelection;
  private inspectionTarget?: InspectionPiece;
  private inspectionBounds?: T.Box3;
  private inspectionDetails?: IfcDetailsReader;
  private inspectionVersion = 0;
  private input: Input;
  private audio = new AudioFX();
  private ring = previewRing();
  private cutRay = new T.Ray();
  private chest = new T.Vector3();
  private level?: Level;
  private sourceFile?: File;
  private modelId?: string;
  private metresPerSourceUnit = 1;
  private player?: Player;
  private mission?: Mission;
  private studio?: PilotStudio;
  pilotPane: HTMLElement | null = null;
  private disposed = false;
  private pending?: PreparedModel;
  private request?: AbortController;
  private returnTo: 'menu' | 'paused' = 'menu';
  private raf = 0;
  private prior = 0;
  private elapsed = 0;
  private runClock = new AttemptClock();
  private records = new ChallengeRecords();
  private recordCourse: string | null = null;
  private attemptActive = false;
  private nextDamageCheck = 0;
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
    this.inspection = new InspectionCamera(canvas);
    this.input = new Input(canvas, {
      phase: () => this.view.phase,
      pause: () => this.pause(),
      back: () => this.back(),
      inspect: () => this.startInspection(),
      pick: (x, y) => void this.pickInspection(x, y),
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
  }
  private discardImport() {
    this.request?.abort();
    this.request = undefined;
    if (this.pending) {
      releaseObject(this.pending.content);
      this.pending = undefined;
    }
  }
  async open(file?: File) {
    if (this.view.phase !== 'import')
      this.returnTo = this.view.phase === 'paused' ? 'paused' : 'menu';
    this.discardImport();
    const request = new AbortController();
    this.request = request;
    try {
      if (file) {
        const format = modelFormat(file.name);
        this.patch({
          phase: 'import',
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
        await initEngines();
        if (!request.signal.aborted) this.usePrepared(1, false);
      }
    } catch (err) {
      if (request.signal.aborted) return;
      const message = err instanceof Error ? err.message : 'Não foi possível abrir o modelo.';
      if (this.view.phase === 'import' && this.view.importInfo?.filename === file?.name) {
        this.patch({ busy: '', error: message });
      } else {
        this.discardImport();
        this.patch({
          phase: this.level ? this.returnTo : 'fatal',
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
    this.patch({ phase: this.returnTo, importInfo: null, error: '', busy: '' });
  }
  async confirmImport(play: boolean) {
    const info = this.view.importInfo,
      request = this.request;
    if (!this.pending || !info || !request || this.view.busy) return;
    const factor = metresPerUnit(info.choice, info.declared);
    if (factor === null) return;
    if (play) this.audio.unlock();
    this.patch({ busy: 'Preparando colisões e caminhos…', error: '' });
    // Permite pintar o estado antes da geração síncrona da malha de navegação.
    await new Promise<void>((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));
    if (request.signal.aborted) return;
    try {
      this.usePrepared(factor, play);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Não foi possível preparar a estrutura.';
      if (this.pending) this.patch({ busy: '', error: message });
      else this.patch({ phase: this.returnTo, importInfo: null, busy: '', error: message });
    }
  }
  private usePrepared(factor: number, play: boolean, layout?: Level['layout']) {
    const source = this.pending!;
    const candidate = buildLevel(source, factor, this.renderer, layout);
    // A partir deste ponto a geometria pertence à fase, inclusive se a preparação falhar.
    this.pending = undefined;
    let player: Player | undefined, mission: Mission;
    try {
      player = new Player(candidate, new T.Group(), this.audio);
      player.actor.setPilot(this.view.pilot);
      player.scout.setEquipped(this.view.droneEquipped);
      mission = new Mission(candidate, this.audio, (s) => this.hint(s));
    } catch (err) {
      player?.dispose();
      candidate.dispose();
      throw err;
    }
    this.finishAttempt('interrompida');
    this.releaseLevel();
    this.level = candidate;
    this.sourceFile = source.sourceFile;
    this.modelId = source.modelId;
    this.metresPerSourceUnit = factor;
    this.player = player;
    this.mission = mission;
    this.stage.scene.add(candidate.model, player.actor.root, mission.root);
    this.stage.fit(candidate.box, candidate.original);
    this.orbit = 0.72;
    this.elevation = 0.37;
    this.framing = 1;
    this.patch({
      phase: 'menu',
      importInfo: null,
      model: candidate.title,
      original: candidate.original,
      total: mission.beacons.length,
      mode: mission.beacons.length ? this.view.mode : 'tour',
      complete: 0,
      hearts: 3,
      time: 0,
      splits: [],
      record: this.courseRecord(),
      recordResult: null,
      aim: false,
      target: false,
      flying: false,
      hint: '',
      error: '',
      busy: '',
    });
    this.preview();
    if (play) this.startAttempt();
  }
  private courseRecord() {
    const layout = this.level?.layout;
    if (!this.modelId || !layout?.relays.length) {
      this.recordCourse = null;
      return null;
    }
    this.recordCourse = courseKey(this.modelId, this.metresPerSourceUnit, layout);
    return this.records.read(this.recordCourse, layout.relays.length);
  }
  private releaseLevel() {
    if (!this.level) return;
    this.closeInspection();
    this.player?.dispose();
    this.mission?.dispose();
    this.level.model.removeFromParent();
    this.level.dispose();
    this.level = undefined;
    this.player = undefined;
    this.mission = undefined;
  }
  clearError() {
    this.patch({ error: '' });
  }
  openPilots() {
    if (this.view.phase !== 'menu' || !this.player) return;
    this.input.clear();
    this.studio = new PilotStudio(this.player.actor);
    this.marker.hidden = true;
    this.patch({ phase: 'pilots', previewPilot: this.view.pilot, hint: '' });
  }
  previewPilot(id: PilotId) {
    if (this.view.phase !== 'pilots') return;
    this.player?.actor.setPilot(id);
    this.patch({ previewPilot: id });
  }
  rotatePilot(angle: number) {
    this.studio?.rotate(angle);
  }
  closePilots(confirm: boolean) {
    if (this.view.phase !== 'pilots' || !this.player) return;
    const pilot = confirm ? this.view.previewPilot : this.view.pilot;
    this.studio?.dispose();
    this.studio = undefined;
    this.stage.scene.add(this.player.actor.root);
    this.player.actor.setPilot(pilot);
    this.patch({ phase: 'menu', pilot, previewPilot: pilot });
    this.preview();
    if (confirm) {
      try { localStorage.setItem('vao-livre.piloto', pilot); } catch { /* Disponível nesta sessão. */ }
    }
  }
  setMode(mode: Mode) {
    if (this.view.phase !== 'menu' || (mode === 'game' && !this.view.total)) return;
    this.patch({ mode });
    this.mission?.showObjectives(mode === 'game');
  }
  equipDrone() {
    if (this.view.phase !== 'menu' && this.view.phase !== 'paused') return;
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
  async play() {
    const phase = this.view.phase;
    if (!this.level || (phase !== 'menu' && phase !== 'won' && phase !== 'lost')) return;
    this.audio.unlock();
    if (!this.level.hasCuts && this.level.measureDamage().removedVolume === 0) {
      this.startAttempt();
      return;
    }
    const layout = this.level.layout;
    this.discardImport();
    const request = new AbortController();
    this.request = request;
    this.patch({ phase: 'loading', busy: 'Restaurando a estrutura…', error: '' });
    try {
      const source = await prepareModel(this.sourceFile, request.signal);
      if (request.signal.aborted) {
        releaseObject(source.content);
        return;
      }
      this.pending = source;
      this.usePrepared(this.metresPerSourceUnit, true, layout);
    } catch (err) {
      if (request.signal.aborted) return;
      this.discardImport();
      this.patch({
        phase,
        busy: '',
        error: err instanceof Error ? err.message : 'Falha ao restaurar a estrutura.',
      });
    }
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
    this.audio.play('start');
    if (this.view.mode === 'game') this.hint('Mire e dispare nos relés âmbar.');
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
    if (!this.mission?.complete) this.runClock.resume();
  }
  pause() {
    if (this.view.phase !== 'playing') return;
    this.runClock.stop();
    if (this.checkResult(this.view.mode === 'game' && !!this.mission?.complete)) return;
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
    const player = this.player, level = this.level;
    if (mode !== 'tour' || (phase !== 'playing' && phase !== 'paused') || !player || !level)
      return false;
    this.runClock.stop();
    this.inspection.open(level.box);
    const extra = level.model.children.filter((node) => node !== level.inspectionRoot.parent);
    this.inspectionSelection = new InspectionSelection(level.inspectionRoot, level.ifcFaceOwners, extra);
    this.stage.scene.add(this.inspectionSelection.objects);
    const { root, scout } = player.actor;
    this.inspectionActors = { pilot: root.visible, drone: scout.root.visible };
    root.visible = scout.root.visible = false;
    this.stage.setInspection(true);
    this.marker.hidden = true;
    this.patch({
      phase: 'inspecting',
      inspectionPreset: this.inspection.preset,
      inspectionPiece: null,
      inspectionVisibility: 'all',
      aim: false,
      target: false,
      hint: '',
    });
    // O evento de saída do pointer lock não pode reabrir a pausa.
    this.releaseControls();
    return true;
  }
  setInspectionPreset(preset: InspectionPreset) {
    if (this.view.phase !== 'inspecting') return;
    this.inspection.setPreset(preset);
    this.patch({ inspectionPreset: this.inspection.preset });
  }
  private async pickInspection(x: number, y: number) {
    const selection = this.inspectionSelection;
    if (this.view.phase !== 'inspecting' || !selection) return;
    const piece = selection.pick(x, y, this.inspection.camera);
    if (!piece) {
      this.clearInspectionSelection();
      return;
    }
    const selected = this.view.inspectionPiece;
    if (piece.format === 'IFC' && selected?.format === 'IFC' &&
        piece.expressId === selected.expressId && selected.status !== 'unavailable') return;
    const version = ++this.inspectionVersion;
    const bounds = selection.show(piece);
    if (bounds.isEmpty()) {
      this.clearInspectionSelection();
      return;
    }
    this.inspectionTarget = piece;
    this.inspectionBounds = bounds;
    if (piece.format === 'GLB') {
      this.patch({ inspectionPiece: { format: 'GLB', name: piece.name, instanceId: piece.instanceId } });
      return;
    }
    const key = { format: 'IFC' as const, expressId: piece.expressId };
    this.patch({ inspectionPiece: { ...key, status: 'loading' } });
    try {
      if (!this.sourceFile) throw Error('O arquivo IFC não está disponível.');
      const details = await (this.inspectionDetails ??= new IfcDetailsReader(this.sourceFile)).get(piece.expressId);
      if (version === this.inspectionVersion)
        this.patch({ inspectionPiece: { ...key, status: 'ready', details } });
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
    this.patch({ inspectionPiece: null });
  }
  hideInspectionPiece() {
    const selection = this.inspectionSelection, part = this.inspectionTarget;
    if (this.view.phase !== 'inspecting' || !selection || !part) return;
    selection.hide(part);
    this.clearInspectionSelection();
    this.patch({ inspectionVisibility: selection.visibility });
  }
  isolateInspectionPiece() {
    const selection = this.inspectionSelection, part = this.inspectionTarget;
    if (this.view.phase !== 'inspecting' || !selection || !part) return;
    selection.isolate(part);
    this.inspection.fit(this.inspectionBounds);
    this.patch({ inspectionVisibility: selection.visibility });
  }
  restoreInspectionVisibility() {
    const selection = this.inspectionSelection;
    if (this.view.phase !== 'inspecting' || !selection) return;
    const isolated = selection.visibility === 'isolated';
    selection.restoreVisibility();
    if (isolated) this.inspection.fit();
    this.patch({ inspectionVisibility: selection.visibility });
  }
  frameInspection(selection = false) {
    if (this.view.phase !== 'inspecting' || (selection && !this.inspectionBounds)) return;
    this.inspection.fit(selection ? this.inspectionBounds : undefined);
  }
  leaveInspection() {
    if (this.view.phase !== 'inspecting') return;
    this.closeInspection();
    this.enter();
  }
  private closeInspection() {
    const original = this.inspectionActors;
    if (!original) return;
    this.inspection.close();
    this.clearInspectionSelection();
    this.inspectionSelection?.dispose();
    this.inspectionDetails?.dispose();
    this.inspectionActors = this.inspectionSelection = this.inspectionDetails = undefined;
    this.patch({ inspectionVisibility: 'all' });
    this.stage.setInspection(false);
    if (this.player) {
      this.player.actor.root.visible = original.pilot;
      this.player.actor.scout.root.visible = original.drone;
    }
  }
  menu() {
    this.closeInspection();
    this.finishAttempt('interrompida');
    this.input.clear();
    this.player?.scout.recall();
    this.audio.thruster(false);
    this.patch({
      phase: 'menu',
      record: this.courseRecord(),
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
      if (this.view.inspectionPiece) this.clearInspectionSelection();
      else this.leaveInspection();
    }
    else if (this.view.phase === 'placing' || this.view.phase === 'won' || this.view.phase === 'lost')
      this.menu();
  }
  pickSpawn() {
    if (this.view.phase !== 'menu') return;
    this.input.clear();
    this.orbit = 0.54;
    this.elevation = 0.88;
    this.framing = 0.93;
    this.patch({ phase: 'placing', error: '', hint: '' });
    this.preview();
  }
  private place(x: number, y: number) {
    if (!this.level || this.view.phase !== 'placing') return;
    this.camera.updateMatrixWorld();
    const ray = new T.Raycaster();
    ray.setFromCamera(new T.Vector2(x, y), this.camera);
    const r = new R.Ray(ray.ray.origin, ray.ray.direction);
    const hit = this.level.terrain.castRayAndGetNormal(r, this.camera.far, true);
    const point =
      hit && hit.normal.y > 0.63
        ? safeFloor(
            this.level.world,
            ray.ray.at(hit.timeOfImpact, new T.Vector3()),
            this.level.terrain,
          )
        : null;
    if (!point) {
      this.hint('Escolha a face superior de uma laje com espaço livre.');
      return;
    }
    setLevelSpawn(this.level, point);
    if (!this.level.authored) {
      this.mission?.dispose();
      this.mission = new Mission(this.level, this.audio, (s) => this.hint(s));
      this.stage.scene.add(this.mission.root);
      this.patch({
        total: this.mission.beacons.length,
        mode: this.mission.beacons.length ? this.view.mode : 'tour',
      });
    }
    this.menu();
    this.hint('Ponto de partida definido.');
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
    if (!this.level || !this.player) return;
    this.player.hide();
    this.mission!.showObjectives(this.view.mode === 'game');
    const own = this.level.original,
      placing = this.view.phase === 'placing',
      box = this.level.box;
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
        scanElevation(location.y - this.player.feet.y) + direction;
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
    const released = this.input.cut.takeReleased();
    const size = released ?? this.input.cut.sizeAt(now);
    const ray = this.cutRay;
    ray.origin.copy(this.camera.position);
    this.camera.getWorldDirection(ray.direction);
    const distance = level.terrain.castRay(new R.Ray(ray.origin, ray.direction), 18, false);
    let target = findCutTarget(level.cuttable, ray, distance);
    if (target) {
      this.chest.copy(player.feet);
      this.chest.y += 1.2;
      const line = this.dir.subVectors(target.point, this.chest);
      const reach = line.length();
      const block = level.terrain.castRay(new R.Ray(this.chest, line.normalize()), reach, false);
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
      mission = this.mission;
    if (!level || !player || !mission) return;
    const phase = this.view.phase;
    if (phase === 'pilots') {
      if (this.pilotPane) this.studio?.render(this.renderer, this.pilotPane, dt, this.clock);
      return;
    }
    if (phase === 'inspecting') {
      this.renderer.render(this.stage.scene, this.inspection.camera);
      return;
    }
    if (phase === 'playing') {
      const drone = player.scout;
      if (this.input.toggleDrone) {
        this.input.toggleDrone = false;
        if (!mission.complete && !player.ledgeState) this.toggleFlight(player);
      }
      const selection = this.input.selectTool;
      this.input.selectTool = null;
      if (selection && !drone.active && !player.ledgeState) {
        this.cancelCut();
        this.input.handOver();
        player.setSight(null);
        player.armed = true;
        this.patch({ tool: selection });
      }
      if (drone.active && this.input.dash) {
        this.input.dash = false;
        if (this.view.mode === 'game') mission.scan(drone.position);
      }
      if (drone.active) drone.look(this.input);
      else player.look(this.input, dt);
      this.debt += dt;
      const game = this.view.mode === 'game';
      const deathY = level.original ? -3.3 : level.box.min.y - 2.2;
      while (this.debt >= FIXED) {
        if (drone.active) drone.step(FIXED, this.input);
        const holding = !!player.ledgeState;
        player.step(FIXED, drone.active ? undefined : this.input);
        if (game && !mission.complete) mission.step(FIXED, player);
        if (holding !== !!player.ledgeState) {
          this.cancelCut();
          this.input.handOver();
        }
        if (player.feet.y < deathY) {
          this.cancelCut();
          this.input.handOver();
          mission.revive(player);
          this.hint('De volta ao ponto de retorno.');
        } else if (drone.active && drone.position.y < deathY) {
          drone.recall();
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
      if (this.clock >= this.nextDamageCheck || lastRelayActivated || victory) {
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
      mission.frame(this.clock, dt);
    }
    this.guide();
    this.stage.animate(this.clock, this.camera);
    this.renderer.render(this.stage.scene, this.camera);
  };
  dispose() {
    window.removeEventListener('pagehide', this.onPageHide);
    this.finishAttempt('interrompida');
    this.disposed = true;
    this.discardImport();
    cancelAnimationFrame(this.raf);
    this.input.dispose();
    this.studio?.dispose();
    this.observer.disconnect();
    this.releaseLevel();
    disposeDecoders();
    this.audio.dispose();
    releaseObject(this.stage.scene);
    this.stage.sun.shadow.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
