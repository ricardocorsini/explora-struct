import assert from 'node:assert/strict';
import test from 'node:test';
import { Input } from '../src/game/input.ts';

function mouseSession(t, hooks) {
  const canvas = new EventTarget();
  globalThis.window = new EventTarget();
  globalThis.document = new EventTarget();
  const input = new Input(canvas, { phase: () => 'playing', connected: () => {}, ...hooks });
  t.after(() => {
    input.dispose();
    delete globalThis.window;
    delete globalThis.document;
  });

  let held = 0;
  function dispatch(target, type, button, buttons) {
    const event = Object.assign(new Event(type), { button, buttons, pointerId: 1 });
    target.dispatchEvent(event);
  }
  function change(button, pressed) {
    const mask = button === 0 ? 1 : 2;
    const next = pressed ? held | mask : held & ~mask;
    // O mouse emite um evento de ponteiro ao iniciar o primeiro botão e ao soltar o último.
    if (!held) dispatch(canvas, 'pointerdown', button, next);
    if (!next) dispatch(window, 'pointerup', button, next);
    dispatch(pressed ? canvas : window, pressed ? 'mousedown' : 'mouseup', button, next);
    held = next;
  }
  function sample() {
    input.poll(1 / 60, 0);
    return { aim: input.aim, fire: input.fire };
  }
  return { canvas, change, sample, input };
}

test('segurar a mira e apertar ou soltar o disparo independentemente', (t) => {
  const { change, sample } = mouseSession(t);
  change(2, true);
  assert.deepEqual(sample(), { aim: true, fire: false });
  change(0, true);
  assert.deepEqual(sample(), { aim: true, fire: true });
  assert.deepEqual(sample(), { aim: true, fire: true });
  change(0, false);
  assert.deepEqual(sample(), { aim: true, fire: false });
  change(0, true);
  change(0, false);
  assert.deepEqual(sample(), { aim: true, fire: true });
  assert.deepEqual(sample(), { aim: true, fire: false });
  change(2, false);
  assert.deepEqual(sample(), { aim: false, fire: false });
});

test('começar pelo disparo e soltar a mira durante a sequência', (t) => {
  const { change, sample } = mouseSession(t);
  change(0, true);
  assert.deepEqual(sample(), { aim: false, fire: true });
  change(2, true);
  assert.deepEqual(sample(), { aim: true, fire: true });
  change(2, false);
  assert.deepEqual(sample(), { aim: false, fire: true });
  change(0, false);
  assert.deepEqual(sample(), { aim: false, fire: false });
});

test('pausar descarta os botões e um clique pendente entre quadros', (t) => {
  const { change, sample, input } = mouseSession(t);
  change(2, true);
  change(0, true);
  input.clear();
  assert.deepEqual(sample(), { aim: false, fire: false });
  change(2, false);
  change(0, false);
  assert.deepEqual(sample(), { aim: false, fire: false });
});

test('o atalho do drone responde uma vez por pressão e a troca não leva o disparo ao piloto', (t) => {
  const { input, change, sample } = mouseSession(t);
  const key = (name, repeat = false) =>
    window.dispatchEvent(Object.assign(new Event('keydown'), { code: name, repeat }));
  key('KeyV');
  assert.equal(input.toggleDrone, true);
  input.toggleDrone = false;
  key('KeyV', true);
  assert.equal(input.toggleDrone, false);
  key('Space');
  change(0, true);
  assert.equal(sample().fire, true);
  input.handOver();
  assert.equal(input.jump, false);
  assert.equal(sample().fire, false);
  assert.equal(input.jumpHeld, true);
  change(0, false);
  sample();
  change(0, true);
  assert.equal(sample().fire, true);
});

test('o atalho de inspeção só é encaminhado no jogo e não repete com a tecla pressionada', (t) => {
  let phase = 'playing', allowed = false, inspections = 0;
  mouseSession(t, {
    phase: () => phase,
    inspect: () => {
      inspections++;
      if (allowed) phase = 'inspecting';
      return allowed;
    },
  });
  const press = (repeat = false) => {
    const e = Object.assign(new Event('keydown', { cancelable: true }), { code: 'KeyI', repeat });
    window.dispatchEvent(e);
    return e.defaultPrevented;
  };
  assert.equal(press(), false);
  assert.equal(press(true), false);
  assert.equal(inspections, 1);
  allowed = true;
  assert.equal(press(), true);
  assert.equal(press(), false);
  assert.equal(inspections, 2);
});

test('o viewer só seleciona no clique ou toque, sem arraste ou pinça', (t) => {
  const picks = [];
  const { canvas } = mouseSession(t, { phase: () => 'inspecting', pick: (...point) => picks.push(point) });
  canvas.getBoundingClientRect = () => ({ left: 10, top: 20, width: 200, height: 100, right: 210, bottom: 120 });
  const fire = (type, x = 110, y = 70, more = {}) => {
    const e = Object.assign(new Event(type), {
      pointerId: 1, button: 0, isPrimary: true, clientX: x, clientY: y, ...more,
    });
    (type === 'pointerdown' ? canvas : window).dispatchEvent(e);
  };
  fire('pointerdown');
  fire('pointerup');
  assert.deepEqual(picks, [[0, 0]]);
  fire('pointerdown');
  fire('pointermove', 118);
  fire('pointerup');
  fire('pointerdown', 110, 70, { button: 2 });
  fire('pointerup');
  fire('pointerdown', 110, 70, { shiftKey: true });
  fire('pointerup');
  fire('pointerdown');
  fire('pointerdown', 120, 75, { pointerId: 2, isPrimary: false });
  fire('pointerup');
  fire('pointerdown');
  fire('pointercancel');
  fire('pointerup');
  fire('pointerdown', 208);
  fire('pointerup', 211);
  assert.deepEqual(picks, [[0, 0]]);
});

test('a medição mostra a prévia no toque e só consome um gesto concluído', (t) => {
  const hovers = [], marked = [], picks = [];
  const { canvas } = mouseSession(t, {
    phase: () => 'inspecting', pick: (...point) => picks.push(point),
    measure: (point) => { marked.push(point); return true; },
    hover: (point) => hovers.push(point),
  });
  canvas.getBoundingClientRect = () => ({ left: 10, top: 20, width: 200, height: 100, right: 210, bottom: 120 });
  const touch = (type, pointerId = 1, clientX = 110) => {
    const e = Object.assign(new Event(type), {
      pointerId, pointerType: 'touch', button: 0, isPrimary: pointerId === 1, clientX, clientY: 70,
    });
    (type === 'pointerdown' ? canvas : window).dispatchEvent(e);
  };
  touch('pointerdown');
  assert.deepEqual(hovers.at(-1), { x: 110, y: 70, touch: true });
  assert.equal(marked.length, 0);
  touch('pointerup');
  assert.deepEqual(marked, [{ x: 110, y: 70, touch: true }]);
  assert.deepEqual(picks, []);
  touch('pointerdown');
  touch('pointermove', 1, 125);
  touch('pointerup', 1, 125);
  assert.equal(hovers.at(-1), null);
  touch('pointerdown');
  touch('pointerdown', 2, 135);
  touch('pointerup');
  assert.equal(marked.length, 1);
  assert.equal(hovers.at(-1), null);
});

test('triângulo alterna o drone e cruz ou R1 sustentam o propulsor', (t) => {
  const { input, sample } = mouseSession(t);
  const pad = {
    connected: true,
    id: 'Controle',
    index: 0,
    axes: [0, 0, 0, 0],
    buttons: Array.from({ length: 17 }, () => ({ value: 0, pressed: false })),
  };
  const old = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: { getGamepads: () => [pad] },
  });
  t.after(() => {
    if (old) Object.defineProperty(globalThis, 'navigator', old);
    else delete globalThis.navigator;
  });
  pad.buttons[3].pressed = true;
  pad.buttons[0].pressed = true;
  sample();
  assert.equal(input.toggleDrone, true);
  input.toggleDrone = false;
  input.handOver();
  sample();
  assert.equal(input.toggleDrone, false);
  assert.equal(input.jumpHeld, true);
  pad.buttons[3].pressed = pad.buttons[0].pressed = false;
  sample();
  assert.equal(input.jumpHeld, false);
  assert.equal(input.jetHeld, false);
  pad.buttons[5].pressed = true;
  sample();
  assert.equal(input.jetHeld, true);
  assert.equal(input.jumpHeld, false);
  pad.buttons[5].pressed = false;
  pad.buttons[3].pressed = true;
  sample();
  assert.equal(input.toggleDrone, true);
});

test('1/2 e as bordas do direcional selecionam os dois emissores', t => {
  const { input, sample } = mouseSession(t);
  const key = code => window.dispatchEvent(Object.assign(new Event('keydown'), { code }));
  key('Digit2');
  assert.equal(input.selectTool, 'cutter');
  key('Digit1');
  assert.equal(input.selectTool, 'pulse');
  const buttons = Array.from({ length: 17 }, () => ({ value: 0, pressed: false }));
  const original = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  Object.defineProperty(globalThis, 'navigator', { configurable: true,
    value: { getGamepads: () => [{ connected: true, index: 0, id: 'Controle', axes: [], buttons }] },
  });
  t.after(() => {
    if (original) Object.defineProperty(globalThis, 'navigator', original);
    else delete globalThis.navigator;
  });
  buttons[15].pressed = true;
  sample();
  assert.equal(input.selectTool, 'cutter');
  input.selectTool = null;
  sample();
  assert.equal(input.selectTool, null);
  buttons[15].pressed = false;
  buttons[14].pressed = true;
  sample();
  assert.equal(input.selectTool, 'pulse');
});
