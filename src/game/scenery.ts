import * as T from 'three';

// Céu, mar e ilhas são desenhados localmente. Nenhum panorama é baixado.
const skyVertex = `
varying vec3 vDir;
void main(){ vDir=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`;
const skyFragment = `
varying vec3 vDir;
uniform float time;
float hash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
float noise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+1.),f.x),f.y);}
void main(){
 vec3 d=normalize(vDir);float h=max(d.y,0.);
 vec3 col=mix(vec3(.72,.79,.72),vec3(.11,.39,.54),pow(min(1.,h),.52));
 vec2 uv=d.xz/max(d.y+.09,.025)*1.55+vec2(time*.003,0.);
 float cloud=.55*noise(uv)+.29*noise(uv*2.1)+.16*noise(uv*4.5);
 col=mix(col,vec3(.93,.86,.71),smoothstep(.52,.77,cloud)*smoothstep(-.02,.14,d.y)*.60);
 float s=max(dot(d,normalize(vec3(-.68,.30,-.63))),0.);
 col+=vec3(.25,.17,.07)*pow(s,14.);col=mix(col,vec3(1.65,1.28,.76),smoothstep(.9988,.9994,s));
 gl_FragColor=vec4(col,1.);
 #include <tonemapping_fragment>
 #include <colorspace_fragment>
}`;
const waterVertex = `
varying vec3 vPoint;
void main(){vec4 wp=modelMatrix*vec4(position,1.);vPoint=wp.xyz;gl_Position=projectionMatrix*viewMatrix*wp;}`;
const waterFragment = `
varying vec3 vPoint;
uniform float time;
float h(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+1.),f.x),f.y);}
void main(){vec2 p=vPoint.xz;
 float a=n(p*.21+time*.09), b=n(p*vec2(.42,1.8)-time*.22);
 float rip=sin((p.y+.7*sin(p.x*.52+time*.6)+a*3.)*2.8+time*1.8);
 float dist=length(cameraPosition-vPoint);
 vec3 col=mix(vec3(.024,.24,.28),vec3(.09,.45,.44),.37+.48*a);
 float crest=smoothstep(.90,.995,rip)*smoothstep(.48,.78,b)*(1.-smoothstep(28.,160.,dist));
 col+=vec3(.26,.35,.29)*crest;
 vec3 toEye=normalize(cameraPosition-vPoint);
 col+=vec3(.08,.12,.11)*pow(1.-max(toEye.y,0.),2.);
 col=mix(col,vec3(.60,.72,.66),smoothstep(65.,270.,dist)*.98);
 gl_FragColor=vec4(col,1.);
 #include <tonemapping_fragment>
 #include <colorspace_fragment>
}`;
function island(seed: number, rad: number, height: number) {
  let s = seed;
  const rand = () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296;
  const positions: number[] = [],
    colors: number[] = [],
    index: number[] = [];
  const count = 22,
    ring = Array.from({ length: count }, () => 0.75 + 0.25 * rand());
  const shade = new T.Color();
  for (let layer = 0; layer < 5; layer++)
    for (let i = 0; i < count; i++) {
      const angle = (i * 2 * Math.PI) / count,
        r = rad * ring[i] * [1, 0.87, 0.67, 0.45, 0.1][layer];
      positions.push(
        Math.cos(angle) * r + layer * 0.55,
        layer === 0 ? -1 : [0, 0.22, 0.46, 0.84, 1][layer] * (0.67 + 0.33 * rand()) * height,
        Math.sin(angle) * r * 0.62,
      );
      shade
        .setHex([0x4e7773, 0x799185, 0x637f75, 0x71968a, 0x829d88][layer])
        .multiplyScalar(0.88 + 0.12 * rand());
      colors.push(shade.r, shade.g, shade.b);
      if (layer < 4) {
        const j = (i + 1) % count,
          a = layer * count + i,
          b = layer * count + j;
        index.push(a, a + count, b, b, a + count, j + (layer + 1) * count);
      }
    }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(positions, 3));
  g.setAttribute('color', new T.Float32BufferAttribute(colors, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return new T.Mesh(
    g,
    new T.MeshStandardMaterial({ vertexColors: true, flatShading: true, side: T.DoubleSide }),
  );
}
export class Scenery {
  readonly scene = new T.Scene();
  readonly sun = new T.DirectionalLight(0xffe4bb, 2.85);
  private readonly landscapeFog = new T.FogExp2(0xb4cbc2, 0.006);
  private readonly inspectionBackground = new T.Color(0x263a40);
  private readonly sky: T.Mesh<T.SphereGeometry, T.ShaderMaterial>;
  private readonly sea: T.Mesh<T.PlaneGeometry, T.ShaderMaterial>;
  private readonly horizon = new T.Group();
  constructor() {
    this.scene.fog = this.landscapeFog;
    this.sky = new T.Mesh(
      new T.SphereGeometry(1, 40, 20),
      new T.ShaderMaterial({
        uniforms: { time: { value: 0 } },
        vertexShader: skyVertex,
        fragmentShader: skyFragment,
        side: T.BackSide,
        depthWrite: false,
        fog: false,
      }),
    );
    this.sky.renderOrder = -100;
    this.sky.frustumCulled = false;
    this.scene.add(this.sky);
    this.sea = new T.Mesh(
      new T.PlaneGeometry(1, 1),
      new T.ShaderMaterial({
        uniforms: { time: { value: 0 } },
        vertexShader: waterVertex,
        fragmentShader: waterFragment,
      }),
    );
    this.sea.rotation.x = -Math.PI / 2;
    this.scene.add(this.sea, this.horizon);
    const hemi = new T.HemisphereLight(0xe4f3f6, 0x8c9682, 1.72);
    this.scene.add(hemi, this.sun, this.sun.target);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.bias = -0.00016;
    this.sun.shadow.normalBias = 0.024;
    this.sun.shadow.camera.near = 0.1;
    for (let i = 0; i < 20; i++) {
      const angle = i * 2.399963 + 0.54,
        dist = 87 + (i % 4) * 30;
      const land = island(267 + i * 106, 13 + (i % 5) * 7, 6 + ((i * 7) % 18));
      land.position.set(Math.cos(angle) * dist, 0, Math.sin(angle) * dist);
      land.rotation.y = angle;
      this.horizon.add(land);
    }
  }
  fit(bounds: T.Box3, original: boolean) {
    const dim = bounds.getSize(new T.Vector3()),
      ctr = bounds.getCenter(new T.Vector3());
    const span = Math.max(28, dim.x, dim.y, dim.z);
    this.sea.position.set(ctr.x, original ? -4.45 : bounds.min.y - 2.8, ctr.z);
    this.sea.scale.setScalar(Math.max(1500, span * 10));
    this.horizon.position.copy(this.sea.position);
    this.horizon.scale.setScalar(Math.max(1, span / 46));
    const shadow = Math.max(22, Math.min(span * 0.8, 170));
    Object.assign(this.sun.shadow.camera, {
      left: -shadow,
      right: shadow,
      top: shadow,
      bottom: -shadow,
      far: shadow * 6.3,
    });
    this.sun.shadow.camera.updateProjectionMatrix();
    this.sun.target.position.copy(ctr);
    this.sun.position.copy(ctr).add(new T.Vector3(-1.13, 1.95, 1.3).multiplyScalar(shadow));
  }
  setInspection(active: boolean) {
    this.sky.visible = this.sea.visible = this.horizon.visible = !active;
    this.scene.fog = active ? null : this.landscapeFog;
    this.scene.background = active ? this.inspectionBackground : null;
  }
  animate(t: number, cam: T.PerspectiveCamera) {
    this.sky.position.copy(cam.position);
    this.sky.scale.setScalar(cam.far * 0.85);
    this.sky.material.uniforms.time.value = t;
    this.sea.material.uniforms.time.value = t;
  }
}

export function concreteTexture(renderer: T.WebGLRenderer) {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const ctx = c.getContext('2d')!,
    img = ctx.createImageData(256, 256);
  let seed = 7;
  const r = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;
  for (let y = 0; y < 256; y++) {
    const grain = 2 * r() + Math.sin(y / 10) * 1.6;
    for (let x = 0; x < 256; x++) {
      const v = 239 + grain + r() * 12 - (y % 64 === 0 ? 8 : 0);
      const i = 4 * (x + y * 256);
      img.data[i] = v;
      img.data[i + 1] = v;
      img.data[i + 2] = v;
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  for (let i = 0; i < 125; i++) {
    ctx.fillStyle = 'rgba(76,71,60,.13)';
    ctx.beginPath();
    ctx.ellipse(r() * 256, r() * 256, 0.45 + r() * 1.5, 0.3 + r() * 1.2, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  const tex = new T.CanvasTexture(c);
  tex.colorSpace = T.SRGBColorSpace;
  tex.wrapS = tex.wrapT = T.RepeatWrapping;
  tex.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy());
  return tex;
}
