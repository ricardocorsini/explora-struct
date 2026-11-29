import * as T from 'three';

/** Uma única nuvem reutilizada por piloto. O ponto de impacto permanece no piso. */
export class LandingDust {
  private material = new T.MeshBasicMaterial({
    color: 0xc8bca4,
    transparent: true,
    depthWrite: false,
  });
  private cloud = new T.InstancedMesh(new T.IcosahedronGeometry(1), this.material, 8);
  private puff = new T.Object3D();
  private age = 0;
  private strength = 0;

  constructor() {
    this.cloud.name = 'Poeira do pouso';
    this.cloud.visible = false;
    this.cloud.frustumCulled = false;
    this.cloud.instanceMatrix.setUsage(T.DynamicDrawUsage);
  }
  emit(parent: T.Object3D, feet: T.Vector3, strength: number) {
    if (this.cloud.parent !== parent) parent.add(this.cloud);
    this.cloud.position.copy(feet);
    this.cloud.visible = true;
    this.strength = strength;
    this.age = 0;
    this.update(0);
  }
  update(dt: number) {
    if (!this.cloud.visible) return;
    this.age += dt;
    const t = this.age / (0.2 + 0.25 * this.strength);
    if (t >= 1) {
      this.clear();
      return;
    }
    this.material.opacity = 0.35 * this.strength * (1 - t) ** 2;
    for (let i = 0; i < this.cloud.count; i++) {
      const a = i * 2.4;
      const radius = 0.12 + (0.35 + 0.42 * this.strength) * t * (1 + 0.14 * Math.sin(a));
      const size = (0.04 + 0.09 * t) * (0.5 + this.strength);
      this.puff.position.set(radius * Math.cos(a), 0.04 + t * 0.12, radius * Math.sin(a));
      this.puff.scale.set(size * 1.6, size * 0.62, size);
      this.puff.updateMatrix();
      this.cloud.setMatrixAt(i, this.puff.matrix);
    }
    this.cloud.instanceMatrix.needsUpdate = true;
  }
  clear() {
    this.cloud.visible = false;
  }
  dispose() {
    this.cloud.removeFromParent();
    this.cloud.dispose();
    this.cloud.geometry.dispose();
    this.material.dispose();
  }
}
