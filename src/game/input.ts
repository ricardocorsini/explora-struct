import type { CutSize, Phase, Tool } from './types';

export type InspectionPointer = { x: number; y: number; touch: boolean };
interface Hooks {
  phase: () => Phase;
  pause: () => void;
  back: () => void;
  inspect: () => boolean;
  minimap?: () => void;
  pick: (x: number, y: number) => void;
  measure?: (point: InspectionPointer) => boolean;
  hover?: (point: InspectionPointer | null) => void;
  confirm: (x: number, y: number) => void;
  connected: (value: boolean) => void;
  lock: (value: boolean) => void;
}
const inspectionPointer = (e: PointerEvent): InspectionPointer =>
  ({ x: e.clientX, y: e.clientY, touch: e.pointerType === 'touch' });
const dead = (v: number) => Math.sign(v) * Math.max(0, (Math.abs(v) - 0.15) / 0.85);
const PRIMARY = 1;
const SECONDARY = 2;
// Medir o botão nos eventos de entrada mantém um toque curto mesmo entre quadros lentos.
export class CutTrigger {
  private down = false;
  private started: number | null = null;
  private released: CutSize | null = null;

  sizeAt(now: number): CutSize {
    return this.started !== null && now - this.started >= 550 ? 'pilot' : 'drone';
  }
  setPressed(pressed: boolean, now: number) {
    if (pressed === this.down) return;
    this.down = pressed;
    if (pressed) this.started = now;
    else {
      if (this.started !== null) this.released = this.sizeAt(now);
      this.started = null;
    }
  }
  takeReleased() {
    const released = this.released;
    this.released = null;
    return released;
  }
  cancel() {
    this.started = this.released = null;
  }
}

export class Input {
  readonly keys = new Set<string>();
  moveX = 0;
  moveZ = 0;
  run = false;
  aim = false;
  fire = false;
  jumpHeld = false;
  jetHeld = false;
  padActive = false;
  jump = false;
  dash = false;
  recenter = false;
  toggleDrone = false;
  selectTool: Tool | null = null;
  readonly cut = new CutTrigger();
  private padFire = false;
  lookX = 0;
  lookY = 0;
  zoom = 0;
  private mouseButtons = 0;
  private firePressed = false;
  private waitForFireRelease = false;
  private dragPointer?: number;
  private inspectionTap?: { id: number; x: number; y: number };
  private previous: boolean[] = [];
  private controller = '';
  private initial?: [number, number];
  private lastX = 0;
  private lastY = 0;
  private dragging = false;
  private ignoreMouseUntil = 0;
  private menuDirection = 0;
  private nextMenu = 0;
  private abort = new AbortController();
  constructor(
    private canvas: HTMLCanvasElement,
    private hooks: Hooks,
  ) {
    const o = { signal: this.abort.signal };
    window.addEventListener(
      'keydown',
      (e) => {
        if (e.metaKey || e.ctrlKey || e.altKey) return;
        const phase = hooks.phase();
        if (e.code === 'Escape' && !e.repeat) {
          e.preventDefault();
          hooks.back();
          return;
        }
        if (e.code === 'KeyM' && !e.repeat && (phase === 'playing' || phase === 'inspecting') &&
            !(typeof HTMLElement !== 'undefined' && e.target instanceof HTMLElement && e.target.closest('input, textarea, select'))) {
          e.preventDefault();
          hooks.minimap?.();
          return;
        }
        if (phase === 'playing' && e.code === 'KeyI') {
          if (!e.repeat && hooks.inspect()) e.preventDefault();
          return;
        }
        if (phase !== 'playing') {
          if (phase === 'placing' && e.code === 'Enter') {
            e.preventDefault();
            hooks.confirm(0, 0);
            return;
          }
          if (
            phase !== 'placing' &&
            ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)
          ) {
            const target = e.target;
            // Os campos e o controle do corte tratam as setas nativamente.
            if (phase === 'inspecting' && target instanceof HTMLElement &&
                target.closest('input, textarea, select')) return;
            e.preventDefault();
            this.focusStep(e.code === 'ArrowUp' || e.code === 'ArrowLeft' ? -1 : 1);
          }
          return;
        }
        const controls = [
          'KeyW',
          'KeyA',
          'KeyS',
          'KeyD',
          'KeyE',
          'KeyC',
          'ShiftLeft',
          'ShiftRight',
          'Space',
          'ArrowUp',
          'ArrowDown',
          'ArrowLeft',
          'ArrowRight',
          'KeyF',
          'KeyQ',
          'KeyV',
          'Digit1',
          'Digit2',
        ];
        if (!controls.includes(e.code)) return;
        e.preventDefault();
        this.padActive = false;
        this.keys.add(e.code);
        if (e.code === 'KeyF') this.syncTrigger();
        if (!e.repeat) {
          if (e.code === 'Space') this.jump = true;
          if (e.code === 'KeyE') this.dash = true;
          if (e.code === 'KeyC') this.recenter = true;
          if (e.code === 'KeyF') this.firePressed = true;
          if (e.code === 'Digit1') this.selectTool = 'pulse';
          if (e.code === 'Digit2') this.selectTool = 'cutter';
          if (e.code === 'KeyV') this.toggleDrone = true;
        }
      },
      o,
    );
    window.addEventListener(
      'keyup',
      (e) => {
        this.keys.delete(e.code);
        if (e.code === 'KeyF') this.syncTrigger();
      },
      o,
    );
    // mousedown e mouseup chegam para cada botão, inclusive quando outro continua pressionado.
    canvas.addEventListener(
      'mousedown',
      (e) => {
        if (hooks.phase() !== 'playing') return;
        this.padActive = false;
        this.mouseButtons = e.buttons;
        this.syncTrigger();
        if (e.button === 0) {
          this.firePressed = true;
          this.requestLock();
        }
      },
      o,
    );
    window.addEventListener(
      'mouseup',
      (e) => {
        this.mouseButtons &= e.buttons;
        this.syncTrigger();
      },
      o,
    );
    canvas.addEventListener(
      'pointerdown',
      (e) => {
        this.padActive = false;
        if (hooks.phase() === 'inspecting') {
          this.inspectionTap = e.isPrimary && e.button === 0 && !e.shiftKey && !e.ctrlKey &&
            !e.metaKey && !e.altKey ? { id: e.pointerId, x: e.clientX, y: e.clientY } : undefined;
          if (e.pointerType === 'touch')
            hooks.hover?.(this.inspectionTap ? inspectionPointer(e) : null);
          return;
        }
        this.dragPointer = e.pointerId;
        this.lastX = e.clientX;
        this.lastY = e.clientY;
        if (hooks.phase() === 'placing' && e.button === 0) this.initial = [e.clientX, e.clientY];
        this.dragging = false;
      },
      o,
    );
    window.addEventListener(
      'pointerup',
      (e) => {
        if (hooks.phase() === 'inspecting') {
          const tap = this.inspectionTap;
          this.inspectionTap = undefined;
          if (!tap || tap.id !== e.pointerId || e.button !== 0 ||
              Math.hypot(e.clientX - tap.x, e.clientY - tap.y) > 4) return;
          const b = canvas.getBoundingClientRect();
          if (!b.width || !b.height || e.clientX < b.left || e.clientX >= b.right ||
              e.clientY < b.top || e.clientY >= b.bottom) return;
          if (!hooks.measure?.(inspectionPointer(e)))
            hooks.pick((2 * (e.clientX - b.left)) / b.width - 1, 1 - (2 * (e.clientY - b.top)) / b.height);
          return;
        }
        if (e.pointerId !== this.dragPointer) return;
        this.dragPointer = undefined;
        if (hooks.phase() === 'placing' && this.initial && !this.dragging && e.button === 0) {
          const b = canvas.getBoundingClientRect();
          hooks.confirm(
            (2 * (e.clientX - b.left)) / b.width - 1,
            1 - (2 * (e.clientY - b.top)) / b.height,
          );
        }
        this.initial = undefined;
      },
      o,
    );
    window.addEventListener(
      'pointercancel',
      () => {
        this.inspectionTap = undefined;
        hooks.hover?.(null);
        this.dragPointer = undefined;
        this.initial = undefined;
        this.mouseButtons = 0;
        this.firePressed = false;
        this.cut.cancel();
        this.syncTrigger();
      },
      o,
    );
    window.addEventListener(
      'pointermove',
      (e) => {
        const phase = hooks.phase(),
          locked = document.pointerLockElement === canvas;
        if (phase === 'inspecting') {
          const tap = this.inspectionTap;
          if (tap?.id === e.pointerId && Math.hypot(e.clientX - tap.x, e.clientY - tap.y) > 4) {
            this.inspectionTap = undefined;
            hooks.hover?.(null);
          }
          if (e.target === canvas && e.isPrimary && e.pointerType !== 'touch')
            hooks.hover?.(!e.buttons ? inspectionPointer(e) : null);
          return;
        }
        if (phase !== 'playing' && phase !== 'placing') return;
        if (!locked && e.pointerId !== this.dragPointer) return;
        if (locked && performance.now() < this.ignoreMouseUntil) return;
        const dx = locked ? e.movementX : e.clientX - this.lastX,
          dy = locked ? e.movementY : e.clientY - this.lastY;
        this.lastX = e.clientX;
        this.lastY = e.clientY;
        // Alguns sistemas emitem um deslocamento de tela inteira ao capturar o ponteiro.
        if (locked && (Math.abs(dx) > 180 || Math.abs(dy) > 180)) return;
        if (phase === 'playing' && (dx || dy) && e.pointerType !== 'touch') this.padActive = false;
        if (
          this.initial &&
          Math.hypot(e.clientX - this.initial[0], e.clientY - this.initial[1]) > 4
        )
          this.dragging = true;
        this.lookX += dx * 0.003;
        this.lookY -= dy * 0.0028;
      },
      o,
    );
    canvas.addEventListener(
      'wheel',
      (e) => {
        if (hooks.phase() === 'placing') {
          e.preventDefault();
          this.zoom += Math.sign(e.deltaY) * 0.11;
        }
      },
      { ...o, passive: false },
    );
    canvas.addEventListener('pointerleave', () => hooks.hover?.(null), o);
    canvas.addEventListener('contextmenu', (e) => e.preventDefault(), o);
    document.addEventListener(
      'pointerlockchange',
      () => {
        const value = document.pointerLockElement === canvas;
        hooks.lock(value);
        this.lookX = this.lookY = 0;
        this.ignoreMouseUntil = performance.now() + 120;
        if (!value && hooks.phase() === 'playing') hooks.pause();
      },
      o,
    );
    window.addEventListener(
      'blur',
      () => {
        this.clear();
        if (hooks.phase() === 'playing') hooks.pause();
      },
      o,
    );
    document.addEventListener(
      'visibilitychange',
      () => {
        if (document.hidden && hooks.phase() === 'playing') hooks.pause();
      },
      o,
    );
  }
  focusStep(direction: number) {
    const buttons = [
      ...document.querySelectorAll<HTMLButtonElement>('button[data-pad]:not(:disabled)'),
    ].filter(
      (el) =>
        el.offsetParent !== null &&
        !el.closest('[inert]') &&
        (!document.querySelector('[aria-modal=true]') || !!el.closest('[aria-modal=true]')),
    );
    if (!buttons.length) return;
    const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
    buttons[
      index < 0
        ? direction > 0
          ? 0
          : buttons.length - 1
        : (index + direction + buttons.length) % buttons.length
    ].focus();
  }
  requestLock() {
    if (
      document.pointerLockElement === this.canvas ||
      !this.canvas.requestPointerLock ||
      navigator.userActivation?.isActive === false
    )
      return;
    try {
      const result = this.canvas.requestPointerLock();
      if (result) void result.catch(() => {});
    } catch {
      /* Setas e arraste continuam disponíveis. */
    }
  }
  poll(dt: number, time: number) {
    let pad: Gamepad | undefined;
    try {
      pad = Array.from(navigator.getGamepads?.() ?? []).find((p): p is Gamepad => !!p?.connected);
    } catch {
      /* Sem gamepad neste sistema. */
    }
    const id = pad ? pad.index + '/' + pad.id : '';
    if (id !== this.controller) {
      const lost = this.controller && !id;
      this.previous = [];
      this.controller = id;
      if (lost) this.padActive = false;
      this.hooks.connected(!!pad);
      if (lost && this.hooks.phase() === 'playing') this.hooks.pause();
    }
    const buttons = pad ? pad.buttons.map((b) => b.pressed || b.value > 0.5) : [];
    const edge = (i: number) => !!buttons[i] && !this.previous[i];
    const x = dead(pad?.axes[0] ?? 0),
      z = -dead(pad?.axes[1] ?? 0);
    const rx = dead(pad?.axes[2] ?? 0),
      ry = dead(pad?.axes[3] ?? 0);
    if (
      Math.abs(x) + Math.abs(z) + Math.abs(rx) + Math.abs(ry) > 0.04 ||
      buttons.some((b, i) => b && !this.previous[i])
    )
      this.padActive = true;
    const phase = this.hooks.phase();
    if (phase === 'playing') {
      if (edge(9)) {
        this.hooks.pause();
        this.previous = buttons;
        return;
      }
      this.moveX = x + Number(this.keys.has('KeyD')) - Number(this.keys.has('KeyA'));
      this.moveZ = z + Number(this.keys.has('KeyW')) - Number(this.keys.has('KeyS'));
      const mag = Math.hypot(this.moveX, this.moveZ);
      if (mag > 1) {
        this.moveX /= mag;
        this.moveZ /= mag;
      }
      this.aim = !!(this.mouseButtons & SECONDARY) || !!buttons[6] || this.keys.has('KeyQ');
      this.padFire = !!buttons[7];
      this.syncTrigger();
      const wantsFire =
        this.firePressed ||
        !!(this.mouseButtons & PRIMARY) ||
        !!buttons[7] ||
        this.keys.has('KeyF');
      this.firePressed = false;
      if (!wantsFire) this.waitForFireRelease = false;
      this.fire = wantsFire && !this.waitForFireRelease;
      this.run =
        this.keys.has('ShiftLeft') ||
        this.keys.has('ShiftRight') ||
        !!buttons[10] ||
        (this.padActive && mag > 0.82);
      this.jumpHeld = this.keys.has('Space') || !!buttons[0];
      this.jetHeld = this.jumpHeld || !!buttons[5];
      this.jump ||= edge(0);
      this.dash ||= edge(2);
      this.toggleDrone ||= edge(3);
      if (edge(14)) this.selectTool = 'pulse';
      if (edge(15)) this.selectTool = 'cutter';
      this.recenter ||= edge(11);
      this.lookX +=
        (rx + Number(this.keys.has('ArrowRight')) - Number(this.keys.has('ArrowLeft'))) *
        dt *
        (this.aim ? 1.65 : 2.55);
      this.lookY +=
        (-ry + Number(this.keys.has('ArrowUp')) - Number(this.keys.has('ArrowDown'))) *
        dt *
        (this.aim ? 1.24 : 1.85);
    } else if (phase === 'placing') {
      this.lookX += rx * dt * 1.9;
      this.lookY -= ry * dt * 1.5;
      this.zoom -= z * dt;
      if (edge(0)) this.hooks.confirm(0, 0);
      if (edge(1) || edge(9)) this.hooks.back();
    } else {
      const direction =
        buttons[13] || buttons[15] || z < -0.55 || x > 0.55
          ? 1
          : buttons[12] || buttons[14] || z > 0.55 || x < -0.55
            ? -1
            : 0;
      if (direction && (direction !== this.menuDirection || time > this.nextMenu)) {
        this.focusStep(direction);
        this.nextMenu = time + (direction === this.menuDirection ? 0.16 : 0.4);
      }
      this.menuDirection = direction;
      if (edge(0)) {
        const el = document.activeElement;
        if (el instanceof HTMLButtonElement && !el.disabled) el.click();
        else this.focusStep(1);
      }
      if (edge(1) || edge(9)) this.hooks.back();
    }
    this.previous = buttons;
  }
  private syncTrigger() {
    this.cut.setPressed(!!(this.mouseButtons & PRIMARY) || this.keys.has('KeyF') || this.padFire, performance.now());
  }
  handOver() {
    this.cut.cancel();
    this.waitForFireRelease ||= this.fire;
    this.firePressed = this.jump = this.dash = this.fire = this.recenter = false;
  }
  clear() {
    this.keys.clear();
    this.mouseButtons = 0;
    this.firePressed = false;
    this.selectTool = null;
    this.padFire = !!this.previous[7];
    this.syncTrigger();
    this.cut.cancel();
    this.toggleDrone = false;
    this.waitForFireRelease = !!this.previous[7];
    this.dragPointer = undefined;
    this.inspectionTap = undefined;
    this.hooks.hover?.(null);
    this.jump = this.dash = this.recenter = this.aim = this.fire = this.jumpHeld = false;
    this.jetHeld = false;
    this.moveX = this.moveZ = this.lookX = this.lookY = this.zoom = 0;
    this.initial = undefined;
  }
  dispose() {
    this.abort.abort();
    this.clear();
  }
}
