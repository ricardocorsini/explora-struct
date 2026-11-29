import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AttemptClock, ChallengeRecords, courseKey, formatTime } from '../src/game/records.ts';

function browserStorage(t) {
  const items = new Map();
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (key) => items.get(key) ?? null,
      setItem: (key, value) => items.set(key, value),
    },
  });
  t.after(() => delete globalThis.localStorage);
  return items;
}

test('salva somente o melhor tempo com as parciais da mesma vitória', (t) => {
  browserStorage(t);
  const first = new ChallengeRecords(), other = new ChallengeRecords();
  assert.equal(first.save('pavilhão', [320], 2), null);
  assert.deepEqual(first.save('pavilhão', [300, 800], 2), { bestTime: 800, improved: true });
  assert.deepEqual(other.read('pavilhão', 2), [300, 800]);
  assert.deepEqual(other.save('pavilhão', [380, 720], 2), { bestTime: 720, improved: true });
  assert.deepEqual(first.save('pavilhão', [280, 750], 2), { bestTime: 720, improved: false });
  assert.deepEqual(first.save('pavilhão', [220, 720], 2), { bestTime: 720, improved: false });
  assert.deepEqual(new ChallengeRecords().read('pavilhão', 2), [380, 720]);
  assert.equal(first.read('estação', 2), null);
});

test('recupera recordes válidos e mantém o resultado da sessão se a gravação falhar', (t) => {
  const items = browserStorage(t);
  new ChallengeRecords().save('estação', [42, 98], 2);
  const key = [...items.keys()][0];
  items.set(key, '[88,24]');
  const records = new ChallengeRecords();
  assert.equal(records.read('estação', 2), null);
  assert.equal(records.save('estação', [24, 88], 2)?.improved, true);
  localStorage.setItem = () => { throw new Error('Sem espaço'); };
  assert.equal(records.save('estação', [17, 78], 2)?.improved, true);
  assert.deepEqual(records.read('estação', 2), [17, 78]);
  assert.deepEqual(new ChallengeRecords().read('estação', 2), [24, 88]);
});

test('separa o recorde de outra versão do modelo, escala, partida ou objetivos', () => {
  const spawn = { x: 1, y: 0, z: 0 }, relay = { x: 1, y: 3, z: 4 };
  const layout = { spawn, relays: [relay], patrols: [] };
  const course = courseKey('arquivo', 0.001, layout);
  assert.equal(course, courseKey('arquivo', 0.001, structuredClone(layout)));
  assert.notEqual(course, courseKey('outro', 0.001, layout));
  assert.notEqual(course, courseKey('arquivo', 0.01, layout));
  assert.notEqual(course, courseKey('arquivo', 0.001, { ...layout, spawn: { ...spawn, x: 2 } }));
  assert.notEqual(course, courseKey('arquivo', 0.001, { ...layout, relays: [{ ...relay, z: 5 }] }));
});

test('cronometra só enquanto a tentativa está ativa e congela após a última parcial', () => {
  const clock = new AttemptClock();
  assert.equal(clock.time(100), 0);
  clock.resume(100);
  assert.equal(clock.time(1335), 123);
  clock.stop(2405);
  assert.equal(clock.time(6000), 230);
  clock.resume(6500);
  clock.resume(6600);
  clock.stop(7315);
  assert.equal(clock.time(9000), 312);
  assert.equal(formatTime(6459, 1), '01:04,5');
  assert.equal(formatTime(6459), '01:04,59');
  clock.reset();
  assert.equal(clock.time(9250), 0);
});
