import * as THREE from 'three';
import {
  BlendFunction,
  BloomEffect,
  EffectComposer,
  EffectPass,
  KernelSize,
  NoiseEffect,
  OutlineEffect,
  RenderPass,
  ToneMappingEffect,
  ToneMappingMode,
  VignetteEffect,
} from 'postprocessing';
import { qualityProfile, settings, type Settings } from '../settings/settings';

/**
 * Owns the WebGL renderer and the post-processing chain:
 * scene -> bloom (emissives only, via high luminance threshold) -> ACES tone mapping
 * -> vignette + very subtle film grain.
 */
export class Renderer {
  readonly gl: THREE.WebGLRenderer;
  readonly composer: EffectComposer;
  private bloom: BloomEffect;
  private grain: NoiseEffect;
  private bloomPass: EffectPass;
  private finishPass: EffectPass;
  private camera: THREE.Camera;
  /** interactable glow: faint on every control, bright on the hovered one, gold on the guide's target */
  readonly outlines: { idle: OutlineEffect; hover: OutlineEffect; spot: OutlineEffect };

  constructor(canvas: HTMLCanvasElement, scene: THREE.Scene, camera: THREE.Camera) {
    this.camera = camera;
    const s = settings.get();
    const q = qualityProfile(s.quality);

    this.gl = new THREE.WebGLRenderer({
      canvas,
      powerPreference: 'high-performance',
      antialias: false, // MSAA handled by the composer
      stencil: false,
      depth: false,
    });
    this.gl.setPixelRatio(q.pixelRatio);
    this.gl.outputColorSpace = THREE.SRGBColorSpace;
    // Tone mapping happens in the post chain, so the renderer itself stays linear.
    this.gl.toneMapping = THREE.NoToneMapping;
    this.gl.shadowMap.enabled = true;
    this.gl.shadowMap.type = THREE.PCFShadowMap;

    this.composer = new EffectComposer(this.gl, {
      frameBufferType: THREE.HalfFloatType,
      multisampling: q.msaa,
    });
    this.composer.addPass(new RenderPass(scene, camera));

    // Screen-space outline glow: smooth whatever the mesh (AI-generated parts have ragged
    // normals, which made shell-based glows jagged). x-ray keeps recessed knobs fully ringed.
    const outline = (color: string, strength: number, kernel: KernelSize, pulse = 0, xRay = true) =>
      new OutlineEffect(scene, camera, {
        blendFunction: BlendFunction.SCREEN,
        edgeStrength: strength,
        pulseSpeed: pulse,
        visibleEdgeColor: new THREE.Color(color).getHex(),
        hiddenEdgeColor: xRay ? new THREE.Color(color).getHex() : 0x000000,
        blur: true,
        kernelSize: kernel,
        xRay,
        resolutionScale: 0.75,
      });
    this.outlines = {
      idle: outline('#8fd4b4', 0.9, KernelSize.VERY_SMALL, 0, false),
      hover: outline('#5DCAA5', 9, KernelSize.LARGE),
      spot: outline('#ffb52e', 22, KernelSize.VERY_LARGE, 0.3),
    };
    this.composer.addPass(new EffectPass(camera, this.outlines.idle, this.outlines.hover, this.outlines.spot));

    this.bloom = new BloomEffect({
      mipmapBlur: true,
      luminanceThreshold: 1.0, // only HDR emissives (> 1.0) bloom
      luminanceSmoothing: 0.2,
      intensity: 1.4,
      radius: 0.72,
      resolutionScale: q.bloomResolution,
    });
    this.bloomPass = new EffectPass(camera, this.bloom);
    this.composer.addPass(this.bloomPass);

    const toneMapping = new ToneMappingEffect({ mode: ToneMappingMode.ACES_FILMIC });
    const vignette = new VignetteEffect({ offset: 0.32, darkness: 0.55 });
    this.grain = new NoiseEffect({ blendFunction: BlendFunction.OVERLAY, premultiply: false });
    this.grain.blendMode.opacity.value = 0.06;
    this.finishPass = new EffectPass(camera, toneMapping, vignette, this.grain);
    this.composer.addPass(this.finishPass);

    this.applySettings(s);
    settings.subscribe((next) => this.applySettings(next));
  }

  setSize(w: number, h: number): void {
    this.composer.setSize(w, h);
    if (this.camera instanceof THREE.PerspectiveCamera) {
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
    }
  }

  render(dt: number): void {
    this.composer.render(dt);
  }

  private applySettings(s: Readonly<Settings>): void {
    const q = qualityProfile(s.quality);
    if (this.gl.getPixelRatio() !== q.pixelRatio) {
      this.gl.setPixelRatio(q.pixelRatio);
      this.setSize(window.innerWidth, window.innerHeight);
    }
    this.composer.multisampling = q.msaa;
    this.bloom.resolution.scale = q.bloomResolution;
    this.bloomPass.enabled = s.bloom;
    this.grain.blendMode.opacity.value = s.filmGrain ? 0.06 : 0;
  }
}
