import * as T from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

export const inspectionPresets = {
  perspective: { label: 'Perspectiva', back: [1, 0.72, 1.25] },
  plan: { label: 'Planta', back: [0, 1, 0] },
  front: { label: 'Frontal', back: [0, 0, 1] },
  right: { label: 'Lateral direita', back: [1, 0, 0] },
  rear: { label: 'Fundos', back: [0, 0, -1] },
  left: { label: 'Lateral esquerda', back: [-1, 0, 0] },
  isometric: { label: 'Isométrica', back: [1, 1, 1] },
} as const;
export type InspectionPreset = keyof typeof inspectionPresets;
export interface InspectionCameraState {
  preset: InspectionPreset;
  position: T.Vector3Tuple;
  target: T.Vector3Tuple;
  zoom: number;
  aspect: number;
  frame: { min: T.Vector3Tuple; max: T.Vector3Tuple };
}

const padding = 1.19;
const near = 0.001;

export class InspectionCamera {
  private readonly perspective = new T.PerspectiveCamera(45, 1, near);
  private readonly orthographic = new T.OrthographicCamera(-1, 1, 1, -1, near);
  private readonly modelBounds = new T.Box3();
  private readonly frameBounds = new T.Box3();
  private controls?: OrbitControls;
  private modelSpan = 1;
  private aspect = 1;
  private activePreset: InspectionPreset = 'perspective';

  constructor(private readonly canvas: HTMLElement | null = null) {}

  get preset() { return this.activePreset; }
  get camera() { return this.preset === 'perspective' ? this.perspective : this.orthographic; }

  snapshot(): InspectionCameraState | null {
    if (!this.controls) return null;
    const tuple = (v: T.Vector3): T.Vector3Tuple => [v.x, v.y, v.z];
    return {
      preset: this.preset,
      position: tuple(this.camera.position),
      target: tuple(this.controls.target),
      zoom: this.camera.zoom,
      aspect: this.aspect,
      frame: { min: tuple(this.frameBounds.min), max: tuple(this.frameBounds.max) },
    };
  }

  restore(state: InspectionCameraState) {
    if (!this.controls || !Object.hasOwn(inspectionPresets, state.preset)) return;
    this.frameBounds.min.fromArray(state.frame.min);
    this.frameBounds.max.fromArray(state.frame.max);
    // Recria o controle para descartar qualquer gesto em andamento e recuperar o tipo de projeção.
    this.applyPreset(state.preset);
    const camera = this.camera, controls = this.controls!;
    controls.target.fromArray(state.target);
    camera.position.fromArray(state.position);
    camera.zoom = state.zoom;
    const back = this.direction();
    const frame = this.measure(back, this.aspect);
    if (camera instanceof T.PerspectiveCamera && this.aspect !== state.aspect) {
      const factor = frame.distance / this.measure(back, state.aspect).distance;
      camera.position.sub(controls.target).multiplyScalar(factor).add(controls.target);
    }
    this.project(frame);
    camera.updateProjectionMatrix();
    controls.update();
  }

  open(bounds: T.Box3) {
    this.modelBounds.copy(bounds);
    this.modelSpan = Math.max(0.01, bounds.getSize(new T.Vector3()).length());
    this.frameBounds.copy(bounds);
    this.applyPreset('perspective');
  }

  setPreset(preset: InspectionPreset) {
    if (this.controls && preset !== this.preset) this.applyPreset(preset);
  }

  close() {
    if (this.canvas) this.controls?.dispose();
    this.controls = undefined;
  }

  fit(bounds = this.modelBounds) {
    const controls = this.controls;
    if (!controls || bounds.isEmpty()) return;
    const camera = this.camera;
    const back = this.direction();
    this.frameBounds.copy(bounds);
    controls.target.copy(bounds.getCenter(new T.Vector3()));
    const frame = this.measure(back, this.aspect);
    this.project(frame);
    camera.zoom = 1;
    camera.position.copy(controls.target).addScaledVector(
      back,
      camera instanceof T.PerspectiveCamera ? frame.distance : this.modelSpan * 1.5,
    );
    camera.updateProjectionMatrix();
    controls.update();
  }

  resize(width: number, height: number) {
    const aspect = Math.max(1, width) / Math.max(1, height);
    if (aspect === this.aspect) return;
    const previous = this.aspect;
    this.aspect = aspect;
    const controls = this.controls;
    if (!controls) return;
    const back = this.direction();
    const frame = this.measure(back, aspect);
    const camera = this.camera;
    // Conserva o zoom relativo ao enquadramento e o alvo escolhido pelo usuário.
    if (camera instanceof T.PerspectiveCamera) {
      const ratio = frame.distance / this.measure(back, previous).distance;
      camera.position.sub(controls.target).multiplyScalar(ratio).add(controls.target);
    }
    this.project(frame);
    camera.updateProjectionMatrix();
    controls.update();
  }

  private applyPreset(preset: InspectionPreset) {
    this.close();
    this.activePreset = preset;
    const camera = this.camera;
    // Na planta, -Z fica no topo da tela e +X à direita.
    if (preset === 'plan') camera.up.set(0, 0, -1);
    else camera.up.set(0, 1, 0);
    const [x, y, z] = inspectionPresets[preset].back;
    camera.position.set(x, y, z);
    const controls = new OrbitControls(camera, this.canvas);
    controls.minDistance = 2 * near;
    controls.minZoom = 0.05;
    controls.maxZoom = 100;
    if (preset !== 'perspective') {
      controls.enableRotate = false;
      controls.mouseButtons.LEFT = T.MOUSE.PAN;
      controls.touches.ONE = T.TOUCH.PAN;
    }
    this.controls = controls;
    this.fit(this.frameBounds);
  }

  private direction() {
    return new T.Vector3().subVectors(this.camera.position, this.controls!.target).normalize();
  }

  private measure(back: T.Vector3, aspect: number) {
    const right = new T.Vector3().crossVectors(this.camera.up, back).normalize();
    const up = new T.Vector3().crossVectors(back, right);
    const half = this.frameBounds.getSize(new T.Vector3()).multiplyScalar(0.5);
    const point = new T.Vector3();
    const slope = Math.tan(T.MathUtils.degToRad(this.perspective.fov / 2));
    let distance = 4 * near, halfHeight = 2 * near;
    // Projeta os oito cantos. Em perspectiva, cada canto tem sua própria profundidade.
    for (const x of [-half.x, half.x])
      for (const y of [-half.y, half.y])
        for (const z of [-half.z, half.z]) {
          point.set(x, y, z);
          const extent = Math.max(Math.abs(point.dot(right)) / aspect, Math.abs(point.dot(up)));
          const depth = point.dot(back);
          halfHeight = Math.max(halfHeight, extent * padding);
          distance = Math.max(distance, depth + Math.max(4 * near, extent * padding / slope));
        }
    return { distance, halfHeight };
  }

  private project({ distance, halfHeight }: { distance: number; halfHeight: number }) {
    if (this.preset === 'perspective') {
      this.controls!.maxDistance = Math.max(this.modelSpan * 12, distance * 6);
      this.perspective.aspect = this.aspect;
      this.perspective.far = this.controls!.maxDistance + 2 * this.modelSpan;
    } else {
      this.orthographic.left = -halfHeight * this.aspect;
      this.orthographic.right = halfHeight * this.aspect;
      this.orthographic.top = halfHeight;
      this.orthographic.bottom = -halfHeight;
      this.orthographic.far = this.modelSpan * 4;
    }
  }
}
