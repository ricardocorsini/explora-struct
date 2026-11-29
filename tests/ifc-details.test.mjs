import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { before, test } from 'node:test';
import { IfcAPI, LogLevel } from 'web-ifc';
import { readIfcPiece, readIfcSpatialIndex } from '../src/import/ifc-details.ts';
import { allIfc, ifcCategories, ifcHierarchy, orderedStoreys } from '../src/game/ifc-tree.ts';

const fixture = readFileSync(new URL('../public/modelos/pavilhao-de-concreto.ifc', import.meta.url), 'utf8');
const api = new IfcAPI();
before(async () => {
  await api.Init();
  api.SetLogLevel(LogLevel.LOG_LEVEL_ERROR);
});

function model(t, text = fixture) {
  const id = api.OpenModel(new TextEncoder().encode(text));
  t.after(() => api.CloseModel(id));
  return id;
}

test('a ficha identifica viga e pilar vizinhos com nome, classe, pavimento e GlobalId', (t) => {
  const id = model(t);
  assert.deepEqual(readIfcPiece(api, id, 245), {
    expressId: 245, name: 'V01', ifcClass: 'IfcBeam', elementType: null, storey: 'Galeria',
    globalId: '0GsvYOCZr1vBlz59D8H_qX', groups: [],
  });
  assert.deepEqual(readIfcPiece(api, id, 131), {
    expressId: 131, name: 'P01', ifcClass: 'IfcColumn', elementType: null, storey: 'Térreo',
    globalId: '1rHIvOJE98h9SmUHXp8rDH', groups: [],
  });
});

test('a ficha junta conjuntos do elemento, propriedades do tipo e quantidades declaradas', (t) => {
  const extra = [
    "#501=IFCPROPERTYSINGLEVALUE('Comprimento',$,IFCLENGTHMEASURE(2500.125),#7);",
    "#502=IFCPROPERTYLISTVALUE('Opcoes',$,(IFCLABEL('A'),IFCLABEL('B')),$);",
    "#503=IFCPROPERTYSET('00aaaaaaaaaaaaaaaaaaaa',$,'Medidas',$,(#501,#502));",
    "#504=IFCRELDEFINESBYPROPERTIES('01aaaaaaaaaaaaaaaaaaaa',$,$,$,(#245),#503);",
    "#505=IFCPROPERTYSINGLEVALUE('Referencia',$,IFCIDENTIFIER('T-25'),$);",
    "#506=IFCPROPERTYSET('02aaaaaaaaaaaaaaaaaaaa',$,'Dados de tipo',$,(#505));",
    "#507=IFCBEAMTYPE('03aaaaaaaaaaaaaaaaaaaa',$,'Viga 25 x 40',$,$,(#506),$,$,$,.BEAM.);",
    "#508=IFCRELDEFINESBYTYPE('04aaaaaaaaaaaaaaaaaaaa',$,$,$,(#245),#507);",
    "#509=IFCQUANTITYLENGTH('Comprimento bruto',$,#7,2800.,$);",
    "#510=IFCELEMENTQUANTITY('05aaaaaaaaaaaaaaaaaaaa',$,'Quantidades',$,$,(#509));",
    "#511=IFCRELDEFINESBYPROPERTIES('06aaaaaaaaaaaaaaaaaaaa',$,$,$,(#245),#510);",
  ].join('\n');
  const extended = fixture.replace(/ENDSEC;\s*END-ISO-10303-21;/, extra + '\nENDSEC;\nEND-ISO-10303-21;');
  const beam = readIfcPiece(api, model(t, extended), 245);
  assert.equal(beam.elementType, 'Viga 25 x 40');
  assert.deepEqual(Object.fromEntries(beam.groups.map((g) => [g.name, g.fields])), {
    Medidas: [{ name: 'Comprimento', value: '2500,125 mm' }, { name: 'Opcoes', value: 'A · B' }],
    'Dados de tipo': [{ name: 'Referencia', value: 'T-25' }],
    Quantidades: [{ name: 'Comprimento bruto', value: '2800 mm' }],
  });
});

test('o índice contém os pavimentos e classes declarados e a busca não depende de acentos', (t) => {
  const index = readIfcSpatialIndex(api, model(t), [62, 85, 131, 245, 264]);
  assert.deepEqual(orderedStoreys(index), [
    { expressId: 22, name: 'Térreo', elevation: 0 },
    { expressId: 24, name: 'Galeria', elevation: 3200 },
  ]);
  assert.deepEqual(index.elements.find(({ expressId }) => expressId === 85), {
    expressId: 85, storeyId: 24, ifcClass: 'IfcSlab', name: 'Laje da galeria',
    globalId: '0g7SjnhIHF6RUnTr$dOQ2P',
  });
  assert.deepEqual(ifcCategories(index, 22), ['IfcSlab', 'IfcColumn']);
  assert.deepEqual(ifcCategories(index, 24), ['IfcSlab', 'IfcBeam']);
  assert.deepEqual(ifcHierarchy(index, { floor: 24, category: 'IfcSlab' }, '0G7SJNHIHF6RUNTR$DOQ2P'), [
    { storeyId: 24, categories: [{ category: 'IfcSlab', elements: [index.elements[1]] }] },
  ]);
  assert.deepEqual(ifcHierarchy(index, allIfc, 'laje do terreo')[0].categories[0].elements, [index.elements[0]]);
  assert.deepEqual(ifcHierarchy(index, { floor: 24, category: 'IfcBeam' }, 'laje'), []);
});

test('segue contenção em espaço, agregação e aninhamento sem confundir referência com contenção', (t) => {
  const extra = [
    "#501=IFCSPACE('00aaaaaaaaaaaaaaaaaaaa',#23,'Sala',$,$,$,$,$,.ELEMENT.,$,$);",
    "#502=IFCRELAGGREGATES('01aaaaaaaaaaaaaaaaaaaa',#23,$,$,#24,(#501));",
    "#503=IFCRELCONTAINEDINSPATIALSTRUCTURE('02aaaaaaaaaaaaaaaaaaaa',#23,$,$,(#245),#501);",
    "#504=IFCRELNESTS('03aaaaaaaaaaaaaaaaaaaa',#23,$,$,#245,(#85));",
    "#505=IFCRELREFERENCEDINSPATIALSTRUCTURE('04aaaaaaaaaaaaaaaaaaaa',#23,$,$,(#264),#24);",
  ].join('\n');
  const extended = fixture.replace(/^#87=.*;\r?\n/m, '')
    .replace(/ENDSEC;\s*END-ISO-10303-21;/, extra + '\nENDSEC;\nEND-ISO-10303-21;');
  const index = readIfcSpatialIndex(api, model(t, extended), [85, 245, 264, 62]);
  assert.deepEqual(index.elements.map(({ storeyId }) => storeyId), [24, 24, null, 22]);
  assert.deepEqual(ifcHierarchy(index, { floor: 'unassigned', category: null }, '')[0].categories[0].elements,
    [index.elements[2]]);
});
