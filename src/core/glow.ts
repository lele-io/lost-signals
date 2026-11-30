import * as THREE from 'three';
import { BlendFunction, Effect, KawaseBlurPass, KernelSize } from 'postprocessing';

/** Layers reserved for glow sets (layer 0 stays the normal scene). */
const LAYERS = { idle: 11, hover: 12, spot: 13 } as const;
type SetName = keyof typeof LAYERS;

/** A highlight set: objects are tagged by enabling a layer, so the scene graph is untouched. */
export class GlowSet {
  private objects = new Set<THREE.Object3D>();
  constructor(readonly layer: number) {}
  get size() {
    return this.objects.size;
  }
  add(o: THREE.Object3D) {
    o.layers.enable(this.layer);
    this.objects.add(o);
  }
  clear() {
    for (const o of this.objects) o.layers.disable(this.layer);
    this.objects.clear();
  }
}

const fragment = /* glsl */ `
  uniform sampler2D tGlow;
  uniform sampler2D tMask;
  void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
    vec3 halo = texture2D(tGlow, uv).rgb;
    // keep the control's own face mostly clear, so the light sits around it like a halo
    float inside = clamp(dot(texture2D(tMask, uv).rgb, vec3(0.33)) * 4.0, 0.0, 1.0);
    outputColor = vec4(halo * (1.0 - 0.8 * inside), 1.0);
  }`;

/**
 * Soft halo around interactive controls. Each set is drawn as flat colour into a
 * half-resolution mask, the mask is blurred, and the blur is added over the frame.
 * Unlike shells pushed along normals, this stays smooth on the ragged AI meshes.
 */
export class GlowEffect extends Effect {
  readonly sets: Record<SetName, GlowSet> = {
    idle: new GlowSet(LAYERS.idle),
    hover: new GlowSet(LAYERS.hover),
    spot: new GlowSet(LAYERS.spot),
  };
  private mask: THREE.WebGLRenderTarget;
  private blurred: THREE.WebGLRenderTarget;
  private blur = new KawaseBlurPass({ kernelSize: KernelSize.LARGE });
  private flat = new THREE.MeshBasicMaterial({ depthTest: false, depthWrite: false, toneMapped: false });
  private colors: Record<SetName, THREE.Color> = {
    idle: new THREE.Color('#b1e3c8').multiplyScalar(0.14),
    hover: new THREE.Color('#5DCAA5').multiplyScalar(1.9),
    spot: new THREE.Color('#ffb52e').multiplyScalar(3.2),
  };
  private time = 0;
  private tmpColor = new THREE.Color();

  constructor(private scene: THREE.Scene, private camera: THREE.Camera) {
    super('GlowEffect', fragment, {
      blendFunction: BlendFunction.ADD,
      uniforms: new Map<string, THREE.Uniform>([
        ['tGlow', new THREE.Uniform(null)],
        ['tMask', new THREE.Uniform(null)],
      ]),
    });
    const opts = { type: THREE.HalfFloatType, depthBuffer: false };
    this.mask = new THREE.WebGLRenderTarget(1, 1, opts);
    this.blurred = new THREE.WebGLRenderTarget(1, 1, opts);
    this.uniforms.get('tGlow')!.value = this.blurred.texture;
    this.uniforms.get('tMask')!.value = this.mask.texture;
  }

  override setSize(width: number, height: number) {
    const w = Math.max(1, Math.round(width / 2));
    const h = Math.max(1, Math.round(height / 2));
    this.mask.setSize(w, h);
    this.blurred.setSize(w, h);
    this.blur.setSize(w, h);
  }

  override update(renderer: THREE.WebGLRenderer, _input: THREE.WebGLRenderTarget, dt = 0) {
    this.time += dt;
    const empty = !this.sets.idle.size && !this.sets.hover.size && !this.sets.spot.size;
    const prev = {
      target: renderer.getRenderTarget(),
      clear: renderer.getClearColor(new THREE.Color()),
      alpha: renderer.getClearAlpha(),
      mask: this.camera.layers.mask,
      background: this.scene.background,
      override: this.scene.overrideMaterial,
      shadows: renderer.shadowMap.autoUpdate,
      autoClear: renderer.autoClear,
    };
    renderer.setRenderTarget(this.mask);
    renderer.setClearColor(0x000000, 0);
    renderer.clear(true, false, false);
    if (!empty) {
      this.scene.background = null;
      this.scene.overrideMaterial = this.flat;
      renderer.shadowMap.autoUpdate = false;
      renderer.autoClear = false;
      for (const name of ['idle', 'hover', 'spot'] as const) {
        if (!this.sets[name].size) continue;
        const pulse = name === 'spot' ? 0.65 + 0.35 * Math.sin(this.time * 4.5) : 1;
        this.flat.color.copy(this.tmpColor.copy(this.colors[name]).multiplyScalar(pulse));
        this.camera.layers.set(this.sets[name].layer);
        renderer.render(this.scene, this.camera);
      }
    }
    this.camera.layers.mask = prev.mask;
    this.scene.background = prev.background;
    this.scene.overrideMaterial = prev.override;
    renderer.shadowMap.autoUpdate = prev.shadows;
    renderer.autoClear = prev.autoClear;
    if (!empty) this.blur.render(renderer, this.mask, this.blurred);
    else {
      renderer.setRenderTarget(this.blurred);
      renderer.clear(true, false, false);
    }
    renderer.setClearColor(prev.clear, prev.alpha);
    renderer.setRenderTarget(prev.target);
  }
}
