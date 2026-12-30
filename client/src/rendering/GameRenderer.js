import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { GRAPHICS_PRESETS } from '../config/graphics.js';
import { AmbientOcclusionPass, FinishPass, NEUTRAL_GRADE } from './postfx.js';
import { setQuality } from './quality.js';

// Size of the environment cube the arena is captured into (and of its PMREM).
const ENV_SIZE = 256;

/** Owns the WebGL renderer, scene, camera, post-processing and resolution scaling. */
export class GameRenderer {
  constructor(container, presetId) {
    this.container = container;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance', stencil: false });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    // AgX rolls bright colours off towards white like film does, so neon and lava read as
    // light instead of flat, over-saturated colour.
    this.renderer.toneMapping = THREE.AgXToneMapping;
    this.renderer.toneMappingExposure = 1.25;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.domElement.className = 'game-canvas';
    container.appendChild(this.renderer.domElement);

    this.renderer.info.autoReset = false;

    this.scene = new THREE.Scene();
    // Every scene this renderer draws (the arena, the garage), for GPU restores and preset changes.
    this.scenes = new Set([this.scene]);
    // Reflections. `studioEnvMap` is a soft studio (the garage). `envMap` starts as the same
    // studio and is replaced in place by a capture of the arena (captureEnvironment), so
    // karts and arena surfaces reflect the stadium they are in. Both are applied per
    // material, not to the whole scene.
    this.createEnvMaps();
    this.envVersion = 0;
    this.grade = NEUTRAL_GRADE;
    this.camera = new THREE.PerspectiveCamera(68, 1, 0.1, 1200);
    this.shadowLights = [];
    this.renderScale = 1;
    this.slowTime = 0;
    this.fastTime = 0;
    this.frameEma = 1 / 60;
    this.composer = null;
    this.bloomPass = null;
    this.aoPass = null;
    this.finishPass = null;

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

  createEnvMaps() {
    this.pmrem = new THREE.PMREMGenerator(this.renderer);
    const room = new RoomEnvironment();
    this.studioEnvMap = this.pmrem.fromScene(room, 0.04, 0.1, 100, { size: ENV_SIZE }).texture;
    this.envTarget = this.pmrem.fromScene(room, 0.04, 0.1, 100, { size: ENV_SIZE });
    this.envMap = this.envTarget.texture;
    room.dispose();
    this.envCube = null;
  }

  /**
   * Renders `scene` from `position` into the arena environment map, in place: every
   * material that already uses `envMap` sees the new reflections. Objects in `hide`
   * (karts, effects) are left out of the capture.
   */
  captureEnvironment(scene, position, hide = []) {
    if (this.contextLost) return;
    if (!this.envCube) {
      this.envCube = new THREE.WebGLCubeRenderTarget(ENV_SIZE, { type: THREE.HalfFloatType });
    }
    const cubeCamera = new THREE.CubeCamera(0.5, 1500, this.envCube);
    cubeCamera.position.copy(position);
    const shown = hide.filter((o) => o.visible);
    for (const o of shown) o.visible = false;
    cubeCamera.update(this.renderer, scene);
    for (const o of shown) o.visible = true;
    this.pmrem.fromCubemap(this.envCube.texture, this.envTarget);
  }

  /** The colour grade of the final pass (contrast, saturation, tints, vignette). */
  setGrade(grade = NEUTRAL_GRADE) {
    this.grade = grade;
    this.finishPass?.setGrade(this.preset.grade ? grade : NEUTRAL_GRADE);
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
    this.aoPass = null;
    this.finishPass = null;
    this.buildComposer();
    for (const light of this.shadowLights) light.shadow.map = null;

    const staleStudio = this.studioEnvMap;
    const staleArena = this.envMap;
    this.createEnvMaps();
    this.forEachMaterial((m) => {
      if (m.envMap === staleStudio) m.envMap = this.studioEnvMap;
      else if (m.envMap === staleArena) m.envMap = this.envMap;
    });
    // The arena captures its reflections again on its next frame.
    this.envVersion += 1;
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
    setQuality(preset);
    this.renderScale = 1;
    this.applyShadowSettings();
    this.forEachMaterial((m) => {
      // Materials compile shadow support in, so they must rebuild when shadows toggle.
      if (shadowsChanged) m.needsUpdate = true;
      m.userData.applyQuality?.(preset);
    });
    this.buildComposer();
    this.resize();
  }

  applyShadowSettings() {
    const p = this.preset;
    this.renderer.shadowMap.enabled = p.shadows;
    for (const light of this.shadowLights) {
      light.castShadow = p.shadows;
      // Wider soft edges where the map is sharp enough to afford them.
      light.shadow.radius = p.shadowMapSize >= 2048 ? 2.2 : 1.4;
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
    this.aoPass = null;
    this.finishPass = null;
    if (!this.preset.bloom) return;
    const p = this.preset;
    const target = new THREE.WebGLRenderTarget(1, 1, {
      type: THREE.HalfFloatType,
      samples: p.msaaSamples,
      // Ambient occlusion reads the scene's depth.
      depthTexture: p.ao ? new THREE.DepthTexture(1, 1) : null,
    });
    this.composer = new EffectComposer(this.renderer, target);
    this.renderPass = new RenderPass(this.scene, this.camera);
    this.composer.addPass(this.renderPass);
    if (p.ao) {
      this.aoPass = new AmbientOcclusionPass(this.camera, { resolutionScale: p.aoResolutionScale ?? 0.5 });
      this.composer.addPass(this.aoPass);
    }
    // Only real light sources bloom: neon, lamps, lava, screens (values above 1).
    this.bloomPass = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.48, 0.55, 1.0);
    this.composer.addPass(this.bloomPass);
    this.finishPass = new FinishPass();
    this.finishPass.setGrade(p.grade ? this.grade : NEUTRAL_GRADE);
    this.composer.addPass(this.finishPass);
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
   * weak GPU) it steps down after 0.5 s instead of 1.5 s. Ambient occlusion (High only) is
   * the last thing given up, once the resolution is at its floor, and the first thing back
   * once it is full again; the wide gap between the two keeps it from flickering on and off.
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
    } else if (this.slowTime > slowWindow && this.aoPass?.enabled) {
      this.aoPass.enabled = false;
      this.stepped();
    } else if (this.fastTime > 5 && this.renderScale < 1) {
      this.renderScale = Math.min(1, this.renderScale + 0.05);
      this.stepped();
    } else if (this.fastTime > 5 && this.aoPass && !this.aoPass.enabled) {
      this.aoPass.enabled = true;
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

  /**
   * Draws a scene (the arena by default) through the post-processing chain. `look` can
   * stand in for this frame only: { exposure, grade, bloom: strength factor } (the garage).
   */
  render(scene = this.scene, camera = this.camera, look = null) {
    this.renderer.info.reset();
    const exposure = this.renderer.toneMappingExposure;
    if (look?.exposure) this.renderer.toneMappingExposure = look.exposure;
    if (this.composer) {
      const grade = this.grade;
      const bloom = this.bloomPass.strength;
      if (look?.grade) this.setGrade(look.grade);
      if (look?.bloom !== undefined) this.bloomPass.strength = bloom * look.bloom;
      this.renderPass.scene = scene;
      this.renderPass.camera = camera;
      if (this.aoPass) this.aoPass.camera = camera;
      this.composer.render();
      if (look?.grade) this.setGrade(grade);
      this.bloomPass.strength = bloom;
    } else {
      this.renderer.render(scene, camera);
    }
    this.renderer.toneMappingExposure = exposure;
  }

  dispose() {
    this.resizeObserver.disconnect();
    this.renderer.domElement.removeEventListener('webglcontextlost', this.handleContextLost);
    this.renderer.domElement.removeEventListener('webglcontextrestored', this.handleContextRestored);
    this.composer?.dispose();
    this.envCube?.dispose();
    this.envTarget.dispose();
    this.studioEnvMap.dispose();
    this.pmrem.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
