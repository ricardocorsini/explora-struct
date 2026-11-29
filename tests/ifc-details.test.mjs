import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { before, test } from 'node:test';
import { IfcAPI, LogLevel } from 'web-ifc';
import { readIfcPiece } from '../src/import/ifc-details.ts';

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
