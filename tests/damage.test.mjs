import assert from 'node:assert/strict';
import test from 'node:test';
import { BoxGeometry, PlaneGeometry, Group, Mesh } from 'three';
import { StructuralDamage, structuralMesh, watchStructure } from '../src/game/damage.ts';
import { readAttempts, resolveOutcome, saveAttempt, attemptsKey } from '../src/game/attempts.ts';

test('o limite usa o dano sem arredondar e admite exatamente 60%', () => {
  for (const percent of [null, 0, 59.99, 59.9999, 60]) {
    assert.equal(resolveOutcome(percent, null), null);
    assert.equal(resolveOutcome(percent, 'concluída'), 'concluída');
  }
  for (const percent of [60.0001, 60.01, 100]) {
    for (const fallback of [null, 'interrompida', 'concluída']) {
      assert.equal(resolveOutcome(percent, fallback), 'derrota estrutural');
    }
  }
});

function box(x, width = 1) {
  return new BoxGeometry(width, 2, 2).translate(x, 0, 0);
}
function material(...geometries) {
  const p = [],
    indices = [];
  for (const g of geometries) {
    const base = p.length / 3;
    for (const x of g.index.array) indices.push(base + x);
    for (const x of g.attributes.position.array) p.push(x);
  }
  return {
    positions: Float32Array.from(p),
    indices: Uint32Array.from(indices),
  };
}

test('duas peças idênticas e separadas: um recorte remove metade, repetir conserva a medida', () => {
  const a = box(0),
    b = box(3),
    damage = new StructuralDamage(material(a, b));
  assert.equal(damage.percent, 0);
  damage.measureRemaining(material(b));
  assert.equal(damage.percent, 50);
  damage.measureRemaining(material(b, b));
  assert.equal(damage.percent, 50);
  damage.measureRemaining(material());
  assert.equal(damage.percent, 100);
  damage.measureRemaining(material(a, b));
  assert.equal(damage.percent, 0);
});

test('o último relé pode dar vitória com três de cinco lajes removidas, mas perde com quatro', () => {
  const slabs = Array.from({ length: 5 }, (_, i) =>
    new BoxGeometry(4, 0.5, 8).translate(5 * i, 0.25, 0),
  );
  const damage = new StructuralDamage(material(...slabs));
  damage.measureRemaining(material(...slabs.slice(0, 2)));
  assert.equal(damage.percent, 60);
  assert.equal(resolveOutcome(damage.percent, 'concluída'), 'concluída');
  damage.measureRemaining(material(slabs[0]));
  assert.equal(damage.percent, 80);
  assert.equal(resolveOutcome(damage.percent, 'concluída'), 'derrota estrutural');
});

test('vãos de origem e recortes sobrepostos somente contam o material que desapareceu', () => {
  const parts = [0, 3, 6, 9].map((x) => box(x));
  const damage = new StructuralDamage(material(...parts));
  const original = damage.originalVolume;
  damage.measureRemaining(material(...parts.slice(2)));
  const first = damage.removedVolume;
  damage.measureRemaining(material(parts[3]));
  assert.ok(first > 0 && damage.removedVolume > first && damage.removedVolume < original);
  const second = damage.percent;
  damage.measureRemaining(material(parts[3], box(20)));
  assert.equal(damage.percent, second);
  // Retirar só a duplicata coincidente não abre espaço na união.
  const overlapping = new StructuralDamage(material(parts[0], parts[0], parts[1]));
  overlapping.measureRemaining(material(parts[0], parts[1]));
  assert.equal(overlapping.percent, 0);
});

test('uma laje com abertura de origem tem menos material do que a laje cheia', () => {
  const rect = (w, d, x, z) => new BoxGeometry(w, 0.4, d).translate(x, 0, z);
  const perforated = material(
    rect(2, 6, -2, 0),
    rect(2, 6, 2, 0),
    rect(2, 2, 0, -2),
    rect(2, 2, 0, 2),
  );
  const original = new StructuralDamage(perforated);
  assert.ok(
    original.originalVolume < new StructuralDamage(material(rect(6, 6, 0, 0))).originalVolume,
  );
  original.measureRemaining(material(rect(6, 6, 0, 0)));
  assert.equal(original.percent, 0);
});

test('malha aberta recebe espessura de jogo e material vazio é admitido', () => {
  const floor = new PlaneGeometry(4, 4).rotateX(-Math.PI / 2);
  const meter = new StructuralDamage(material(floor));
  assert.ok(meter.originalVolume > 0 && meter.originalVolume < 4);
  meter.measureRemaining(material());
  assert.equal(meter.percent, 100);
  assert.equal(new StructuralDamage(material()).originalVolume, 0);
});

test('exportações em m, cm e mm coincidem depois da conversão', () => {
  const values = [1, 100, 1000].map((unit) => {
    const g = (x) =>
      box(x)
        .scale(unit, unit, unit)
        .scale(1 / unit, 1 / unit, 1 / unit);
    const d = new StructuralDamage(material(g(0), g(3)));
    d.measureRemaining(material(g(3)));
    return [d.originalVolume, d.percent];
  });
  assert.deepEqual(values[0], values[1]);
  assert.deepEqual(values[1], values[2]);
});

test('fase acompanha remoção real e preserva a referência sem voxelizar a cada leitura', () => {
  const root = new Group(),
    a = new Mesh(box(0)),
    b = new Mesh(box(3)),
    decor = new Group();
  decor.userData.decorativo = true;
  decor.add(new Mesh(box(12)));
  root.add(a, b, decor);
  let reads = 0;
  const measure = watchStructure(root, () => {
    reads++;
    const list = [];
    root.traverseVisible((n) => {
      if (structuralMesh(n)) list.push(n.geometry);
    });
    return material(...list);
  });
  assert.equal(measure().percent, 0);
  decor.clear();
  assert.equal(measure().percent, 0);
  assert.equal(reads, 1);
  root.remove(a);
  assert.equal(measure().percent, 50);
  b.visible = false;
  assert.equal(measure().percent, 100);
});

test('salva tentativas ao lado das anteriores mesmo após recarregar', () => {
  const map = new Map();
  const storage = {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => map.set(k, v),
  };
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: storage,
  });
  try {
    map.set(attemptsKey, 'inválido');
    for (const damagePercent of [0, 12.345])
      saveAttempt({
        model: 'Pavilhão',
        mode: 'tour',
        endedAt: '2026-11-28',
        outcome: 'interrompida',
        damagePercent,
        originalVolume: 100,
        removedVolume: damagePercent,
      });
    assert.deepEqual(
      readAttempts().map((r) => r.damagePercent),
      [0, 12.345],
    );
  } finally {
    delete globalThis.localStorage;
  }
});

test('preenche o interior do cubo e mantém vazia uma cavidade fechada', () => {
  const exterior = new BoxGeometry(4, 4, 4);
  const cavity = new BoxGeometry(2, 2, 2);
  const ix = cavity.index.array;
  for (let i = 0; i < ix.length; i += 3) [ix[i + 1], ix[i + 2]] = [ix[i + 2], ix[i + 1]];
  const solid = new StructuralDamage(material(exterior));
  assert.ok(solid.originalVolume > 60 && solid.originalVolume < 75);
  solid.measureRemaining(material(exterior, cavity));
  assert.ok(solid.removedVolume > 5 && solid.removedVolume < 9);
});
