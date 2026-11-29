/// <reference lib="webworker" />
import {
  IfcAPI,
  IFCPROJECT,
  IFCSIUNIT,
  IFCCONVERSIONBASEDUNIT,
  IFCCONVERSIONBASEDUNITWITHOFFSET,
  IFCSPACE,
  IFCSPATIALZONE,
  IFCOPENINGELEMENT,
  IFCOPENINGSTANDARDCASE,
  IFCVIRTUALELEMENT,
  IFCANNOTATION,
  GEOM_TRIANGLES,
  LogLevel,
} from 'web-ifc';
import wasmUrl from 'web-ifc/web-ifc.wasm?url';
import { Matrix3, Matrix4, Vector3 } from 'three';
import { MAX_TRIANGLES, type LengthUnit } from './units';
import type { IfcBatch, IfcMessage, IfcRequest } from './ifc-data';
import { modelFingerprint } from './fingerprint';
import { readIfcPiece, readIfcSpatialIndex } from './ifc-details';

const worker = self as unknown as DedicatedWorkerGlobalScope;
const post = (message: IfcMessage, transfers: Transferable[] = []) =>
  worker.postMessage(message, transfers);
const prefixes: Record<string, number> = {
  EXA: 1e18,
  PETA: 1e15,
  TERA: 1e12,
  GIGA: 1e9,
  MEGA: 1e6,
  KILO: 1e3,
  HECTO: 1e2,
  DECA: 10,
  DECI: 0.1,
  CENTI: 0.01,
  MILLI: 0.001,
  MICRO: 1e-6,
  NANO: 1e-9,
  PICO: 1e-12,
  FEMTO: 1e-15,
  ATTO: 1e-18,
};
const labels: Record<string, string> = {
  '': 'm',
  CENTI: 'cm',
  MILLI: 'mm',
  DECI: 'dm',
  KILO: 'km',
  MICRO: 'µm',
};
interface Ref {
  value: number;
}
interface DeclaredIfcUnit {
  type: number;
  UnitType?: { value: string };
  Name?: { value: string };
  Prefix?: { value: string };
  ConversionFactor?: Ref;
  ConversionOffset?: { value: number };
}
// Apenas a unidade de comprimento associada ao IfcProject define a escala do arquivo.
// Um projeto em pés, por exemplo, pode conter também a definição SI auxiliar de metro.
function projectUnit(api: IfcAPI, model: number): LengthUnit | null {
  const projects = api.GetLineIDsWithType(model, IFCPROJECT);
  if (!projects.size()) return null;
  const project = api.GetLine(model, projects.get(0));
  if (!project?.UnitsInContext?.value) return null;
  const units: Ref[] = api.GetLine(model, project.UnitsInContext.value)?.Units ?? [];
  function resolve(id: number, seen: Set<number>): LengthUnit | null {
    if (seen.has(id)) return null;
    seen.add(id);
    const line: DeclaredIfcUnit | undefined = api.GetLine(model, id);
    if (!line || line.UnitType?.value !== 'LENGTHUNIT') return null;
    if (line.type === IFCSIUNIT && line.Name?.value === 'METRE') {
      const prefix = line.Prefix?.value ?? '';
      const metres = prefix ? prefixes[prefix] : 1;
      return metres ? { metres, label: labels[prefix] ?? prefix.toLowerCase() + 'metre' } : null;
    }
    if (
      (line.type === IFCCONVERSIONBASEDUNIT || line.type === IFCCONVERSIONBASEDUNITWITHOFFSET) &&
      line.ConversionFactor?.value &&
      !Number(line.ConversionOffset?.value ?? 0)
    ) {
      const factor = api.GetLine(model, line.ConversionFactor.value);
      if (!factor?.UnitComponent?.value) return null;
      const base = resolve(factor.UnitComponent.value, seen);
      if (!base) return null;
      const metres = Number(factor.ValueComponent?.value) * base.metres;
      if (Number.isFinite(metres) && metres > 0)
        return { metres, label: line.Name?.value || 'unidade do arquivo' };
    }
    return null;
  }
  for (const u of units) {
    const result = resolve(u.value, new Set());
    if (result) return result;
  }
  return null;
}
type Solid = { vertices: Float32Array; indices: Uint32Array };
type Placement = { solid: Solid; matrix: Matrix4; expressId: number };
interface BatchPlan {
  cuttable: boolean;
  structural: boolean;
  color: IfcBatch['color'];
  placements: Placement[];
  vertices: number;
  indices: number;
}
const excluded = new Set([
  IFCSPACE,
  IFCSPATIALZONE,
  IFCOPENINGELEMENT,
  IFCOPENINGSTANDARDCASE,
  IFCVIRTUALELEMENT,
  IFCANNOTATION,
]);
function tessellate(api: IfcAPI, model: number) {
  const cache = new Map<number, Solid>(),
    groups = new Map<string, BatchPlan>();
  let nrIndices = 0,
    nrVertices = 0,
    lastProgress = -1;
  let origin: Vector3 | undefined;
  // false devolve as coordenadas nas unidades do arquivo. Uma única conversão, posterior,
  // atende tanto à unidade declarada quanto a uma correção manual feita no menu.
  api.StreamAllMeshes(
    model,
    (mesh, n, total) => {
      const percent = Math.floor((10 * n) / Math.max(total, 1));
      if (percent !== lastProgress) {
        lastProgress = percent;
        post({ type: 'progress', text: 'Lendo geometria IFC · ' + percent * 10 + '%' });
      }
      const type = api.GetLineType(model, mesh.expressID);
      if (excluded.has(type)) return;
      const typeName = api.GetNameFromTypeCode(type).toUpperCase();
      const cuttable = /^IFC(WALL|SLAB)(STANDARDCASE|ELEMENTEDCASE)?$/.test(typeName);
      const structural =
        /^IFC(BEAM|COLUMN|MEMBER|PLATE|SLAB|WALL|FOOTING|PILE|STAIR|STAIRFLIGHT|RAMP|RAMPFLIGHT|ROOF|DEEPFOUNDATION|CAISSONFOUNDATION|REINFORCINGBAR|REINFORCINGMESH|TENDON|BUILTELEMENT|BUILDINGELEMENTPROXY)(STANDARDCASE|ELEMENTEDCASE)?$/.test(
          typeName,
        );
      for (let i = 0; i < mesh.geometries.size(); i++) {
        const placed = mesh.geometries.get(i);
        if (placed.geomType !== GEOM_TRIANGLES) continue;
        let solid = cache.get(placed.geometryExpressID);
        if (!solid) {
          const src = api.GetGeometry(model, placed.geometryExpressID);
          try {
            const vp = src.GetVertexData(),
              ip = src.GetIndexData(),
              vc = src.GetVertexDataSize(),
              ic = src.GetIndexDataSize();
            if (!ic || !vc) continue;
            if (ic % 3 || vc % 6) throw Error('O IFC contém uma malha triangular inválida.');
            if (nrIndices + ic > MAX_TRIANGLES * 3 || nrVertices + vc / 6 > MAX_TRIANGLES * 3)
              throw Error(
                'O modelo excede 400 mil triângulos de colisão. Exporte apenas os pavimentos ou elementos que deseja explorar.',
              );
            solid = { vertices: api.GetVertexArray(vp, vc), indices: api.GetIndexArray(ip, ic) };
            cache.set(placed.geometryExpressID, solid);
          } finally {
            src.delete();
          }
        }
        const vertices = solid.vertices.length / 6;
        nrIndices += solid.indices.length;
        nrVertices += vertices;
        if (nrIndices > 3 * MAX_TRIANGLES || nrVertices > 3 * MAX_TRIANGLES)
          throw Error(
            'O modelo excede o limite de geometria de 400 mil triângulos. Exporte um trecho da estrutura.',
          );
        const { x, y, z, w } = placed.color;
        const color: IfcBatch['color'] = placed.hasColor ? [x, y, z, w] : [0.82, 0.81, 0.77, 1];
        const element = cuttable ? mesh.expressID + '/' + i : Number(structural);
        const key = element + ':' + color.map((c) => Math.round(c * 255)).join('.');
        let group = groups.get(key);
        if (!group) {
          group = { cuttable, structural, color, placements: [], vertices: 0, indices: 0 };
          groups.set(key, group);
        }
        const matrix = new Matrix4().fromArray(placed.flatTransformation);
        origin ??= new Vector3().setFromMatrixPosition(matrix);
        matrix.elements[12] -= origin.x;
        matrix.elements[13] -= origin.y;
        matrix.elements[14] -= origin.z;
        group.vertices += vertices;
        group.indices += solid.indices.length;
        group.placements.push({ solid, matrix, expressId: mesh.expressID });
      }
    },
    false,
  );
  if (!nrIndices)
    throw Error(
      'O IFC não contém sólidos ou faces que possam formar o cenário. Exporte a geometria 3D da estrutura.',
    );
  const v = new Vector3(),
    norm = new Matrix3(),
    batches: IfcBatch[] = [];
  for (const g of groups.values()) {
    const positions = new Float32Array(g.vertices * 3),
      normals = new Float32Array(g.vertices * 3),
      indices = new Uint32Array(g.indices);
    const owners: number[] = [];
    let vertex = 0,
      idx = 0;
    for (const { matrix, solid, expressId } of g.placements) {
      if (owners.at(-1) !== expressId) owners.push(idx / 3, expressId);
      const base = vertex,
        mirror = matrix.determinant() < 0;
      norm.getNormalMatrix(matrix);
      for (let k = 0; k < solid.vertices.length; k += 6) {
        v.fromArray(solid.vertices, k)
          .applyMatrix4(matrix)
          .toArray(positions, vertex * 3);
        v.fromArray(solid.vertices, k + 3)
          .applyNormalMatrix(norm)
          .toArray(normals, vertex * 3);
        vertex++;
      }
      for (let j = 0; j < solid.indices.length; j += 3) {
        indices[idx++] = base + solid.indices[j];
        indices[idx++] = base + solid.indices[j + (mirror ? 2 : 1)];
        indices[idx++] = base + solid.indices[j + (mirror ? 1 : 2)];
      }
    }
    batches.push({
      cuttable: g.cuttable, structural: g.structural, color: g.color, positions, normals, indices,
      faceOwners: new Uint32Array(owners),
    });
  }
  return batches;
}
async function openIfcDocument(buffer: ArrayBuffer) {
  const prefix = new TextDecoder()
    .decode(new Uint8Array(buffer, 0, Math.min(buffer.byteLength, 1024)))
    .trimStart();
  if (!/^ISO-10303-21\s*;/i.test(prefix))
    throw Error(
      'O arquivo não é um IFC-SPF válido. Se estiver compactado, extraia o .ifc antes de abrir.',
    );
  const api = new IfcAPI();
  await api.Init(() => new URL(wasmUrl, worker.location.href).href, true);
  api.SetLogLevel(LogLevel.LOG_LEVEL_ERROR);
  const model = api.OpenModel(new Uint8Array(buffer), {
    COORDINATE_TO_ORIGIN: true,
    ALLOW_INCOMPATIBLE_SCHEMA_ALIASES: false,
  });
  if (model < 0)
    throw Error(
      'O leitor não reconheceu a versão ou o conteúdo do IFC. Confira o cabeçalho FILE_SCHEMA e a exportação 3D.',
    );
  return { api, model };
}

async function sendGeometry(file: File) {
  let document: Awaited<ReturnType<typeof openIfcDocument>> | undefined;
  try {
    const buffer = await file.arrayBuffer();
    document = await openIfcDocument(buffer);
    const { api, model } = document;
    const modelId = await modelFingerprint(buffer);
    const schema = api.GetModelSchema(model);
    let unit: LengthUnit | null = null;
    try {
      unit = projectUnit(api, model);
    } catch {
      /* Referência de unidade incompleta: o menu oferece a seleção manual. */
    }
    const batches = tessellate(api, model);
    post({ type: 'progress', text: 'Organizando pavimentos e categorias IFC…' });
    const ids = new Set<number>();
    for (const { faceOwners } of batches)
      for (let i = 1; i < faceOwners.length; i += 2) ids.add(faceOwners[i]);
    const spatial = readIfcSpatialIndex(api, model, ids);
    const transfers = batches.flatMap(
      (b) => [b.positions.buffer, b.normals.buffer, b.indices.buffer, b.faceOwners.buffer] as ArrayBuffer[],
    );
    post({ type: 'ready', batches, schema, unit, modelId, spatial }, transfers);
  } catch (err) {
    post({
      type: 'error',
      message: err instanceof Error ? err.message : 'Não foi possível ler a geometria do IFC.',
    });
  } finally {
    if (document) document.api.CloseModel(document.model);
  }
}

// A sessão de fichas só existe depois do primeiro clique. Não tessela o arquivo de novo
// e seu modelo WASM é descartado quando o viewer encerra o worker.
let detailsDocument: ReturnType<typeof openIfcDocument> | undefined;
worker.onmessage = async ({ data }: { data: IfcRequest }) => {
  if (data.type === 'geometry') {
    await sendGeometry(data.file);
    return;
  }
  try {
    if (data.file) detailsDocument = data.file.arrayBuffer().then(openIfcDocument);
    if (!detailsDocument) throw Error('O modelo IFC não foi aberto para consulta.');
    const { api, model } = await detailsDocument;
    post({ type: 'details', details: readIfcPiece(api, model, data.expressId) });
  } catch (err) {
    post({
      type: 'details-error',
      expressId: data.expressId,
      message: err instanceof Error ? err.message : 'Não foi possível consultar a peça IFC.',
    });
  }
};
