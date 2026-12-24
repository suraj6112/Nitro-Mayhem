import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { GRAPHICS_PRESETS } from '../config/graphics.js';

/** Owns the WebGL renderer, scene, camera, post-processing and resolution scaling. */
export class GameRenderer {
  constructor(container, presetId) {
    this.container = container;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance', stencil: false });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.domElement.className = 'game-canvas';
    container.appendChild(this.renderer.domElement);

    this.renderer.info.autoReset = false;

    this.scene = new THREE.Scene();
    // Every scene this renderer draws (the arena, the garage), for GPU restores and preset changes.
    this.scenes = new Set([this.scene]);
    // Soft studio reflections, applied per material (karts, metal) rather than to the whole scene,
    // so floors stay dark while painted and metal surfaces still read at night.
    this.envMap = this.createEnvMap();
    this.camera = new THREE.PerspectiveCamera(68, 1, 0.1, 1200);
    this.shadowLights = [];
    this.renderScale = 1;
    this.slowTime = 0;
    this.fastTime = 0;
    this.frameEma = 1 / 60;
    this.composer = null;
    this.bloomPass = null;

    // GPU resets (driver crashes, mobile apps going to the background) lose the WebGL
    // context. three.js re-creates its state on restore and re-uploads geometry and
    // textures, but anything the GPU itself rendered, like the environment map, is gone.
    this.contextLost = false;
    this.onContextLost = null;
    this.onContextRestored = null;
    this.handleContextLost = () => {
      this.contextLost = true;
      this.onContextLost?.();
    };
    this.handleContextRestored = () => {
      this.contextLost = false;
      this.restoreGpuResources();
      this.onContextRestored?.();
    };
    this.renderer.domElement.addEventListener('webglcontextlost', this.handleContextLost);
    this.renderer.domElement.addEventListener('webglcontextrestored', this.handleContextRestored);

    this.setPreset(presetId);
    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(container);
    this.resize();
  }

  createEnvMap() {
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const room = new RoomEnvironment();
    const texture = pmrem.fromScene(room, 0.04).texture;
    room.dispose();
    pmrem.dispose();
    return texture;
  }

  /**
   * Runs after three.js has re-created its own state for a restored context.
   *
   * Render targets and the environment map from the lost context are dropped, never
   * disposed: their dispose listeners belong to the old context, so disposing (or
   * resizing, which disposes) them would delete GPU objects the new context does not own.
   * This runs inside the restore event, before anything is drawn in the new context, so
   * the dropped objects hold no memory there. Objects that keep being used (meshes,
   * textures) are re-uploaded by three.js and must still be disposed normally later.
   */
  restoreGpuResources() {
    this.composer = null;
    this.bloomPass = null;
    this.buildComposer();
    for (const light of this.shadowLights) light.shadow.map = null;

    const stale = this.envMap;
    this.envMap = this.createEnvMap();
    this.forEachMaterial((m) => {
      if (m.envMap === stale) m.envMap = this.envMap;
    });
    this.resize();
  }

  forEachMaterial(fn) {
    for (const scene of this.scenes) {
      scene.traverse((o) => {
        const mats = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
        for (const m of mats) fn(m);
      });
    }
  }

  addShadowLight(light) {
    this.shadowLights.push(light);
    this.applyShadowSettings();
  }

  removeShadowLight(light) {
    this.shadowLights = this.shadowLights.filter((l) => l !== light);
    light.shadow.map?.dispose();
    light.shadow.map = null;
  }

  setPreset(id) {
    const preset = GRAPHICS_PRESETS[id] || GRAPHICS_PRESETS.high;
    const shadowsChanged = this.preset && this.preset.shadows !== preset.shadows;
    this.preset = preset;
    this.renderScale = 1;
    this.applyShadowSettings();
    if (shadowsChanged) {
      // Materials compile shadow support in, so they must rebuild when shadows toggle.
      this.forEachMaterial((m) => {
        m.needsUpdate = true;
      });
    }
    this.buildComposer();
    this.resize();
  }

  applyShadowSettings() {
    const p = this.preset;
    this.renderer.shadowMap.enabled = p.shadows;
    for (const light of this.shadowLights) {
      light.castShadow = p.shadows;
      if (p.shadows && light.shadow.mapSize.x !== p.shadowMapSize) {
        light.shadow.mapSize.set(p.shadowMapSize, p.shadowMapSize);
        light.shadow.map?.dispose();
        light.shadow.map = null;
      }
    }
  }

  buildComposer() {
    if (this.composer) {
      this.composer.dispose();
      this.bloomPass?.dispose();
      this.composer = null;
      this.bloomPass = null;
    }
    if (!this.preset.bloom) return;
    const target = new THREE.WebGLRenderTarget(1, 1, {
      type: THREE.HalfFloatType,
      samples: this.preset.msaaSamples,
    });
    this.composer = new EffectComposer(this.renderer, target);
    this.renderPass = new RenderPass(this.scene, this.camera);
    this.composer.addPass(this.renderPass);
    this.bloomPass = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.62, 0.4, 0.9);
    this.composer.addPass(this.bloomPass);
    this.composer.addPass(new OutputPass());
  }

  resize() {
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    const ratio = Math.min(window.devicePixelRatio || 1, this.preset.maxPixelRatio) * this.renderScale;
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    if (this.composer) {
      this.composer.setPixelRatio(ratio);
      this.composer.setSize(w, h);
      // UnrealBloomPass sizes its blur chain only from setSize, so a cheaper bloom
      // resolution must be applied after the composer has resized every pass.
      const s = this.preset.bloomResolutionScale ?? 1;
      if (s !== 1) this.bloomPass.setSize(Math.max(2, Math.round(w * ratio * s)), Math.max(2, Math.round(h * ratio * s)));
    }
    this.width = w;
    this.height = h;
    this.pixelRatio = ratio;
  }

  /**
   * Lowers resolution when frames run long and restores it when there is headroom.
   * Far below target (under about 36 FPS, typically the first seconds of a busy match on a
   * weak GPU) it steps down after 0.5 s instead of 1.5 s.
   */
  adaptResolution(frameDt) {
    if (!this.preset.dynamicResolution) return;
    this.frameEma += (frameDt - this.frameEma) * 0.05;
    if (this.frameEma > 1 / 48) {
      this.slowTime += frameDt;
      this.fastTime = 0;
    } else if (this.frameEma < 1 / 57) {
      this.fastTime += frameDt;
      this.slowTime = 0;
    } else {
      this.slowTime = 0;
      this.fastTime = 0;
    }
    const slowWindow = this.frameEma > 1 / 36 ? 0.5 : 1.5;
    if (this.slowTime > slowWindow && this.renderScale > this.preset.minRenderScale) {
      this.renderScale = Math.max(this.preset.minRenderScale, this.renderScale - 0.1);
      this.stepped();
    } else if (this.fastTime > 5 && this.renderScale < 1) {
      this.renderScale = Math.min(1, this.renderScale + 0.05);
      this.stepped();
    }
  }

  /** After a resolution step, judge the next one on fresh frames only. */
  stepped() {
    this.slowTime = 0;
    this.fastTime = 0;
    this.frameEma = 1 / 52;
    this.resize();
  }

  /** Draws a scene (the arena by default) through the post-processing chain. */
  render(scene = this.scene, camera = this.camera) {
    this.renderer.info.reset();
    if (this.composer) {
      this.renderPass.scene = scene;
      this.renderPass.camera = camera;
      this.composer.render();
    } else {
      this.renderer.render(scene, camera);
    }
  }

  dispose() {
    this.resizeObserver.disconnect();
    this.renderer.domElement.removeEventListener('webglcontextlost', this.handleContextLost);
    this.renderer.domElement.removeEventListener('webglcontextrestored', this.handleContextRestored);
    this.composer?.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
