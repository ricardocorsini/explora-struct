import * as T from 'three';
import { releaseObject, type avatar } from './art';

const idle = {
  forward: 0,
  side: 0,
  grounded: true,
  aimPitch: null,
  dash: 0,
  brake: 0,
  landing: 0,
  climb: null,
};

export class PilotStudio {
  private scene = new T.Scene();
  private camera = new T.OrthographicCamera(-1, 1, 1, -1, 0.05, 45);
  private key = new T.DirectionalLight(0xffecd5, 3);
  private priorViewport = new T.Vector4();
  private priorScissor = new T.Vector4();
  private angle = -0.36;
  constructor(private actor: ReturnType<typeof avatar>) {
    this.scene.background = new T.Color(0xb3c8c1);
    this.scene.fog = new T.FogExp2(0xb3c8c1, 0.085);
    this.scene.add(new T.HemisphereLight(0xfffbeb, 0x90a6ab, 1.95));
    const rim = new T.DirectionalLight(0xd6f6ff, 2);
    rim.position.set(1.8, 2, -2.5);
    this.key.position.set(-2.8, 4.9, 3.3);
    this.key.castShadow = true;
    this.key.shadow.mapSize.set(1024, 1024);
    Object.assign(this.key.shadow.camera, {
      left: -2,
      right: 2,
      top: 2,
      bottom: -2,
      near: 0.1,
      far: 12,
    });
    this.key.shadow.normalBias = 0.009;
    this.scene.add(rim, this.key);
    const floor = new T.Mesh(
      new T.PlaneGeometry(80, 80),
      new T.MeshStandardMaterial({ color: 0xa6bdb5, roughness: 0.97 }),
    );
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -0.115;
    floor.receiveShadow = true;
    this.scene.add(floor);
    const base = new T.Mesh(
      new T.CylinderGeometry(0.92, 0.94, 0.115, 80),
      new T.MeshStandardMaterial({ color: 0x536b68, roughness: 0.78 }),
    );
    base.position.y = -0.058;
    base.castShadow = base.receiveShadow = true;
    this.scene.add(base);
    const ring = new T.Mesh(
      new T.RingGeometry(0.847, 0.857, 80),
      new T.MeshBasicMaterial({ color: 0xc9d6bc }),
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.002;
    this.scene.add(ring);
    this.camera.position.set(0, 1.47, 4.35);
    this.camera.lookAt(0, 0.86, 0);
    actor.root.position.set(0, -0.033, 0);
    actor.root.rotation.set(0, this.angle, 0);
    actor.setOpacity(1);
    actor.resetPose();
    this.scene.add(actor.root);
  }
  rotate(angle: number) {
    this.angle += angle;
  }
  render(renderer: T.WebGLRenderer, pane: HTMLElement, dt: number, time: number) {
    const w = pane.clientWidth,
      h = pane.clientHeight;
    if (!w || !h) return;
    const aspect = w / h;
    const half = Math.max(1.16, 1.03 / aspect);
    Object.assign(this.camera, {
      left: -half * aspect,
      right: half * aspect,
      top: half,
      bottom: -half,
    });
    this.camera.updateProjectionMatrix();
    this.actor.root.rotation.y = this.angle;
    this.actor.animate(dt, time, idle);
    const x = pane.offsetLeft,
      y = renderer.domElement.clientHeight - pane.offsetTop - h;
    renderer.getViewport(this.priorViewport);
    renderer.getScissor(this.priorScissor);
    const scissor = renderer.getScissorTest();
    renderer.setViewport(x, y, w, h);
    renderer.setScissor(x, y, w, h);
    renderer.setScissorTest(true);
    renderer.render(this.scene, this.camera);
    renderer.setScissorTest(scissor);
    renderer.setScissor(this.priorScissor);
    renderer.setViewport(this.priorViewport);
  }
  dispose() {
    this.actor.root.removeFromParent();
    this.key.shadow.dispose();
    releaseObject(this.scene);
  }
}
