import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import * as T from 'three';
import { releaseObject } from '../game/art';
import { MAX_BYTES, modelFormat, type ImportInfo } from './units';
import type { IfcMessage } from './ifc-data';
import { modelFingerprint } from './fingerprint';

const draco = new DRACOLoader()
  .setDecoderPath(import.meta.env.BASE_URL + 'decoders/draco/')
  .setDecoderConfig({ type: 'wasm' });
draco.setWorkerLimit(2);
const loader = new GLTFLoader().setDRACOLoader(draco).setMeshoptDecoder(MeshoptDecoder);
export function disposeDecoders() {
  draco.dispose();
}
function checkGlb(bytes: ArrayBuffer) {
  const v = new DataView(bytes);
  if (
    bytes.byteLength < 28 ||
    v.getUint32(0, true) !== 0x46546c67 ||
    v.getUint32(4, true) !== 2 ||
    v.getUint32(8, true) !== bytes.byteLength ||
    v.getUint32(16, true) !== 0x4e4f534a
  ) {
    throw Error('Arquivo inválido. Escolha um modelo GLB 2.0.');
  }
  const len = v.getUint32(12, true);
  if (len > bytes.byteLength - 20) throw Error('O arquivo GLB está incompleto.');
  let data;
  try {
    data = JSON.parse(new TextDecoder().decode(new Uint8Array(bytes, 20, len)));
  } catch {
    throw Error('Não foi possível ler o cabeçalho do GLB.');
  }
  for (const r of [...(data.buffers ?? []), ...(data.images ?? [])]) {
    if (r.uri && !/^data:/i.test(r.uri))
      throw Error('Exporte um GLB autocontido, com as texturas e a geometria incorporadas.');
  }
  if (data.extensionsRequired?.includes('KHR_texture_basisu'))
    throw Error(
      'Reexporte as texturas como PNG ou JPEG. Esta versão não lê texturas KTX2 obrigatórias.',
    );
}
export interface PreparedModel {
  sourceFile?: File;
  modelId: string;
  content: T.Group;
  bounds: T.Box3;
  info: ImportInfo;
  original: boolean;
}
function readIfc(file: File, signal: AbortSignal, progress: (text: string) => void) {
  return new Promise<Extract<IfcMessage, { type: 'ready' }>>((resolve, reject) => {
    signal.throwIfAborted();
    const worker = new Worker(new URL('./ifc.worker.ts', import.meta.url), { type: 'module' });
    const stop = () => {
      worker.terminate();
      signal.removeEventListener('abort', abort);
    };
    const abort = () => {
      stop();
      reject(new DOMException('Leitura cancelada', 'AbortError'));
    };
    signal.addEventListener('abort', abort, { once: true });
    worker.onmessage = ({ data }: { data: IfcMessage }) => {
      if (data.type === 'progress') {
        progress(data.text);
        return;
      }
      stop();
      if (data.type === 'error') reject(Error(data.message));
      else resolve(data);
    };
    worker.onerror = () => {
      stop();
      reject(
        Error(
          'O leitor IFC foi interrompido. Confirme se o pacote foi extraído por inteiro e tente novamente.',
        ),
      );
    };
    worker.postMessage(file);
  });
}
export async function prepareModel(
  file: File | undefined,
  signal: AbortSignal,
  progress: (s: string) => void = () => {},
): Promise<PreparedModel> {
  const filename = file?.name ?? 'estacao-mare.glb',
    format = modelFormat(filename);
  if (file && file.size > MAX_BYTES)
    throw Error('O limite por arquivo é de 64 MiB. Exporte uma parte menor da estrutura.');
  let content: T.Group | undefined, modelId: string;
  const info: ImportInfo = { filename, format, declared: null, dimensions: null, choice: null };
  try {
    if (format === 'IFC' && file) {
      const data = await readIfc(file, signal, progress);
      modelId = data.modelId;
      info.schema = data.schema;
      info.declared = data.unit;
      info.choice = data.unit ? 'file' : null;
      content = new T.Group();
      for (const part of data.batches) {
        const geo = new T.BufferGeometry();
        geo.setAttribute('position', new T.BufferAttribute(part.positions, 3));
        geo.setAttribute('normal', new T.BufferAttribute(part.normals, 3));
        geo.setIndex(new T.BufferAttribute(part.indices, 1));
        const [r, g, b, a] = part.color,
          opacity = T.MathUtils.clamp(a, 0, 1);
        const material = new T.MeshStandardMaterial({
          color: new T.Color().setRGB(r, g, b, T.SRGBColorSpace),
          roughness: 0.83,
          side: T.DoubleSide,
          transparent: opacity < 1,
          opacity,
          depthWrite: opacity >= 1,
        });
        const mesh = new T.Mesh(geo, material);
        mesh.userData.structural = part.structural;
        mesh.userData.recortavel = part.cuttable;
        content.add(mesh);
      }
    } else {
      let bytes: ArrayBuffer;
      if (file) bytes = await file.arrayBuffer();
      else {
        const res = await fetch(import.meta.env.BASE_URL + 'modelos/estacao-mare.glb', { signal });
        if (!res.ok) throw Error('O modelo Estação Maré não foi encontrado.');
        bytes = await res.arrayBuffer();
      }
      signal.throwIfAborted();
      checkGlb(bytes);
      modelId = await modelFingerprint(bytes);
      signal.throwIfAborted();
      content = (await loader.parseAsync(bytes, '')).scene;
      info.declared = { label: 'm', metres: 1 };
      info.choice = 'm';
    }
    signal.throwIfAborted();
    content.updateMatrixWorld(true);
    const bounds = new T.Box3().setFromObject(content, true),
      size = bounds.getSize(new T.Vector3());
    if (bounds.isEmpty() || !Number.isFinite(size.length()))
      throw Error('O arquivo não tem uma geometria 3D com dimensões válidas.');
    info.dimensions = [size.x, size.z, size.y];
    return { content, bounds, info, original: !file, sourceFile: file, modelId };
  } catch (err) {
    if (content) releaseObject(content);
    throw err;
  }
}
