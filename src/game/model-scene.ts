import * as T from 'three';
import type { PreparedModel } from '../import/model';
import { MAX_DIAGONAL, type UnitChoice } from '../import/units';
import { releaseObject } from './art';
import { concreteTexture } from './scenery';

export function validateSceneScale(asset: PreparedModel, metres: number) {
  const diagonal = asset.bounds.getSize(new T.Vector3()).length() * metres;
  if (!Number.isFinite(metres) || metres <= 0 || !Number.isFinite(diagonal) || diagonal > MAX_DIAGONAL)
    throw Error('O cenário ultrapassa 2,5 km de diagonal nessa escala. Confira a unidade ou importe um trecho menor.');
}

/** A geometria e a escala pertencem ao cenário visual, não à partida. */
export class ModelScene {
  readonly root = new T.Group();
  readonly placement = new T.Group();
  readonly box = new T.Box3();
  readonly title: string;
  hasGameplayCuts = false;

  constructor(
    readonly asset: PreparedModel,
    public metres: number,
    public unit: UnitChoice,
    renderer: T.WebGLRenderer,
  ) {
    this.title = asset.original ? 'Estação Maré' : asset.info.filename.replace(/\.(glb|ifc)$/i, '');
    this.root.add(this.placement);
    this.setUnits(metres, unit);
    let texture: T.Texture | undefined;
    asset.content.traverse((object) => {
      if (!(object instanceof T.Mesh)) return;
      object.castShadow = object.receiveShadow = true;
      if (!asset.original) return;
      for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
        if (material instanceof T.MeshStandardMaterial && ['calcario', 'concreto', 'sombra'].includes(material.name)) {
          texture ??= concreteTexture(renderer);
          material.map = texture;
          material.needsUpdate = true;
        }
      }
    });
    this.placement.add(asset.content);
    this.root.updateMatrixWorld(true);
  }

  setUnits(metres: number, unit: UnitChoice) {
    validateSceneScale(this.asset, metres);
    this.metres = metres;
    this.unit = unit;
    this.placement.scale.setScalar(metres);
    if (!this.asset.original) {
      const center = this.asset.bounds.getCenter(new T.Vector3());
      this.placement.position.set(-center.x * metres, -this.asset.bounds.min.y * metres, -center.z * metres);
    }
    this.root.updateMatrixWorld(true);
    this.box.copy(this.asset.bounds).applyMatrix4(this.placement.matrixWorld);
  }

  /** Antes da física, a marcação é apenas uma sugestão a validar ao iniciar. */
  floorCandidate(ray: T.Raycaster) {
    const meshes: T.Mesh[] = [];
    this.placement.traverseVisible((object) => {
      if (object instanceof T.Mesh && !object.userData.decorativo) meshes.push(object);
    });
    const hit = ray.intersectObjects(meshes, false)[0];
    if (!hit?.face || !(hit.object instanceof T.Mesh)) return null;
    const matrix = hit.object.matrixWorld.clone();
    if (hit.instanceId !== undefined && hit.object instanceof T.InstancedMesh) {
      const instance = new T.Matrix4();
      hit.object.getMatrixAt(hit.instanceId, instance);
      matrix.multiply(instance);
    }
    const normal = hit.face.normal.clone().applyNormalMatrix(new T.Matrix3().getNormalMatrix(matrix));
    return normal.y > 0.63 ? hit.point : null;
  }

  dispose() {
    this.root.removeFromParent();
    releaseObject(this.root);
  }
}
