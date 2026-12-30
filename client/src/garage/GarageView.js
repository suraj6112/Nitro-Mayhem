import * as THREE from 'three';
import { DEFAULT_VEHICLE_ID, VEHICLES, getCosmetic, math, sanitizeLook, sanitizeVehicleId } from '@nitro/shared';
import { CombatView } from '../effects/CombatView.js';
import { Effects } from '../effects/Effects.js';
import { glowTexture } from '../rendering/textures.js';
import { createKartModel } from '../vehicles/KartModel.js';
import { exhaustColor, flameColor, trailColors } from '../vehicles/trails.js';
import { poseVictory, resetRig } from '../vehicles/victory.js';

// The garage: a showroom scene of its own with the kart on a turntable. It previews
// whatever look the garage screen picks (equipped or not) and acts out the effect of
// the category being browsed: flames for boost trails, a blast for wrecks, the victory
// animation, spinning wheels. Drawn by the game's renderer while the garage is open.

const TABLE_RADIUS = 2.7;
const TABLE_TOP = 0.2;
const AUTO_TURN = 0.28; // rad/s when nobody drags
const WRECK_CYCLE = 3.4;
const TRAIL_CYCLE = 3.2;
const BG = '#070a18';
// The showroom's lights are close and bright: it is shown a little darker than the arenas
// (their exposure is 1.25), with less bloom, deep blacks and the paint's full colour.
const GARAGE_LOOK = {
  exposure: 1.05,
  bloom: 0.45,
  grade: { contrast: 0.2, saturation: 1.1, lift: [0, 0, 0.006], gain: [1, 1, 1], vignette: 0.2 },
};
const THUMB_W = 192;
const THUMB_H = 144;
// Item cards in these categories show a small 3D render of the kart wearing the item
// (or, for vehicles, of each class in the player's look).
export const THUMB_CATEGORIES = new Set(['vehicle', 'body', 'spoiler', 'decal', 'driver']);

function floorTexture() {
  const size = 1024;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  const mid = size / 2;
  const grad = ctx.createRadialGradient(mid, mid, 0, mid, mid, mid);
  grad.addColorStop(0, '#1a2244');
  grad.addColorStop(0.45, '#0e1430');
  grad.addColorStop(1, BG);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  // Fine grid fading out from the centre, and a few concentric rings.
  ctx.lineWidth = 2;
  for (let i = 0; i <= 32; i++) {
    const p = (i / 32) * size;
    ctx.strokeStyle = 'rgba(70, 110, 200, 0.16)';
    ctx.beginPath();
    ctx.moveTo(p, 0); ctx.lineTo(p, size);
    ctx.moveTo(0, p); ctx.lineTo(size, p);
    ctx.stroke();
  }
  for (const [r, a] of [[0.32, 0.5], [0.4, 0.25], [0.55, 0.16]]) {
    ctx.strokeStyle = `rgba(25, 227, 255, ${a})`;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(mid, mid, r * size, 0, Math.PI * 2);
    ctx.stroke();
  }
  const fade = ctx.createRadialGradient(mid, mid, size * 0.25, mid, mid, mid);
  fade.addColorStop(0, 'rgba(7, 10, 24, 0)');
  fade.addColorStop(1, 'rgba(7, 10, 24, 1)');
  ctx.fillStyle = fade;
  ctx.fillRect(0, 0, size, size);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

export class GarageView {
  constructor(renderer) {
    this.renderer = renderer;
    this.built = false;
    this.active = false;
    this.cfg = VEHICLES[DEFAULT_VEHICLE_ID];
    this.model = null;
    this.lookKey = '';
    this.look = null;
    this.focus = 'body';
    this.focusTime = 0;
    // Table yaw: the kart's nose (-Z) turned three-quarters towards the camera.
    this.angle = Math.PI - 0.75;
    this.spin = 0;
    this.idle = 0;
    this.time = 0;
    this.frame = { left: 0, right: 1 };
    this.tmp = new THREE.Vector3();
    this.back = new THREE.Vector3();
    this.flame = { r: 1, g: 1, b: 1 };
    this.emit = [0, 0];
    // Called with a sound name for the preview's effects (the wreck blast).
    this.onSound = null;
  }

  build() {
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(BG);
    scene.fog = new THREE.Fog(BG, 16, 42);
    this.scene = scene;
    this.camera = new THREE.PerspectiveCamera(38, 1, 0.1, 120);

    scene.add(new THREE.HemisphereLight('#9db8ff', '#0c1024', 0.35));
    const key = new THREE.DirectionalLight('#ffffff', 1.5);
    key.position.set(-5, 9, -4);
    key.target.position.set(0, 0, 0);
    key.shadow.camera.left = -4;
    key.shadow.camera.right = 4;
    key.shadow.camera.top = 4;
    key.shadow.camera.bottom = -4;
    key.shadow.camera.near = 1;
    key.shadow.camera.far = 24;
    key.shadow.bias = -0.0006;
    scene.add(key, key.target);
    this.renderer.addShadowLight(key);
    const fill = new THREE.DirectionalLight('#7fa8ff', 0.35);
    fill.position.set(6, 4, 5);
    scene.add(fill);
    const rimA = new THREE.PointLight('#19e3ff', 14, 16, 2);
    rimA.position.set(-4.5, 2.6, 4);
    const rimB = new THREE.PointLight('#ff2bd6', 12, 16, 2);
    rimB.position.set(4.5, 2.4, 3.5);
    scene.add(rimA, rimB);

    // Floor, turntable with a neon edge, and a soft glow under it.
    const floor = new THREE.Mesh(
      new THREE.CircleGeometry(30, 64),
      new THREE.MeshStandardMaterial({ map: floorTexture(), roughness: 0.55, metalness: 0.2 }),
    );
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    scene.add(floor);

    this.table = new THREE.Group();
    scene.add(this.table);
    const deck = new THREE.Mesh(
      new THREE.CylinderGeometry(TABLE_RADIUS, TABLE_RADIUS + 0.12, TABLE_TOP, 48),
      new THREE.MeshStandardMaterial({ color: '#1b2140', roughness: 0.35, metalness: 0.7, envMap: this.renderer.studioEnvMap, envMapIntensity: 0.6 }),
    );
    deck.position.y = TABLE_TOP / 2;
    deck.receiveShadow = true;
    this.table.add(deck);
    const plate = new THREE.Mesh(
      new THREE.RingGeometry(TABLE_RADIUS * 0.82, TABLE_RADIUS * 0.84, 48),
      new THREE.MeshBasicMaterial({ color: new THREE.Color('#19e3ff').multiplyScalar(0.3) }),
    );
    plate.rotation.x = -Math.PI / 2;
    plate.position.y = TABLE_TOP + 0.003;
    this.table.add(plate);
    const edge = new THREE.Mesh(
      new THREE.TorusGeometry(TABLE_RADIUS + 0.06, 0.035, 6, 72),
      new THREE.MeshBasicMaterial({ color: new THREE.Color('#19e3ff').multiplyScalar(1.3) }),
    );
    edge.rotation.x = -Math.PI / 2;
    edge.position.y = TABLE_TOP;
    scene.add(edge);
    const halo = new THREE.Mesh(
      new THREE.PlaneGeometry(TABLE_RADIUS * 3.4, TABLE_RADIUS * 3.4),
      new THREE.MeshBasicMaterial({
        map: glowTexture(), color: new THREE.Color('#19b8ff').multiplyScalar(0.28), transparent: true,
        blending: THREE.AdditiveBlending, depthWrite: false,
      }),
    );
    halo.rotation.x = -Math.PI / 2;
    halo.position.y = 0.01;
    scene.add(halo);

    // Backdrop: a dark curved wall with a ring of neon light bars.
    const wall = new THREE.Mesh(
      new THREE.CylinderGeometry(15, 15, 10, 48, 1, true),
      new THREE.MeshStandardMaterial({ color: '#0b1022', roughness: 0.9, metalness: 0.1, side: THREE.BackSide }),
    );
    wall.position.y = 5;
    scene.add(wall);
    const barGeo = new THREE.BoxGeometry(0.12, 4.2, 0.12);
    const colors = ['#19e3ff', '#ff2bd6', '#7a4dff'];
    this.bars = [];
    for (let i = 0; i < 18; i++) {
      const a = (i / 18) * Math.PI * 2;
      const mat = new THREE.MeshBasicMaterial({ color: new THREE.Color(colors[i % 3]).multiplyScalar(1.6) });
      const bar = new THREE.Mesh(barGeo, mat);
      bar.position.set(Math.sin(a) * 13.5, 2.6 + (i % 2) * 0.6, Math.cos(a) * 13.5);
      scene.add(bar);
      this.bars.push({ mat, base: mat.color.clone(), phase: i * 0.7 });
    }

    this.effects = new Effects(scene, this.renderer.preset);
    this.combat = new CombatView(scene, this.effects);
    this.renderer.scenes.add(scene);
    this.built = true;
  }

  setPreset(preset) {
    if (this.built) this.effects.setPreset(preset);
  }

  /** Opens the garage on a look. */
  show(look, vehicle = DEFAULT_VEHICLE_ID) {
    if (!this.built) this.build();
    this.active = true;
    this.idle = 0;
    this.setLook(look, vehicle);
    this.setFocus(this.focus);
  }

  hide() {
    this.active = false;
    if (!this.built) return;
    this.effects.clear();
    this.combat.clear();
  }

  /** Shows a (possibly not owned) look on a (possibly locked) vehicle class on the turntable. */
  setLook(look, vehicle = this.cfg.id) {
    const full = sanitizeLook(look);
    const cfg = VEHICLES[sanitizeVehicleId(vehicle)];
    const key = `${cfg.id}|${JSON.stringify(full)}`;
    if (key === this.lookKey && this.model) return;
    this.lookKey = key;
    this.look = full;
    this.cfg = cfg;
    this.model?.dispose();
    const paint = getCosmetic(full.paint);
    this.model = createKartModel(this.cfg, { paint: paint.color, finish: paint.finish, look: full, envMap: this.renderer.studioEnvMap });
    this.paintColor = paint.color;
    const wc = this.cfg.wheels;
    const wheelBottom = wc.y - this.cfg.suspension.restLength * 0.6 - wc.radius;
    this.model.root.position.y = TABLE_TOP - wheelBottom;
    this.table.add(this.model.root);
    this.trail = trailColors(getCosmetic(full.trail));
    this.wreckStyle = getCosmetic(full.wreck).style;
    this.victoryStyle = getCosmetic(full.victory).style;
    this.restartPreview();
  }

  /** The category being browsed decides what the preview acts out. */
  setFocus(category) {
    this.focus = category;
    this.restartPreview();
  }

  restartPreview() {
    this.focusTime = 0;
    this.wrecked = false;
    this.emit[0] = 0;
    this.emit[1] = 0;
    if (!this.model) return;
    resetRig(this.model.rig);
    this.model.root.visible = true;
    this.model.root.scale.setScalar(1);
  }

  /** Where the preview area is on screen, as fractions of the width (the UI covers the rest). */
  setFrame(left, right) {
    this.frame.left = math.clamp(left, 0, 1);
    this.frame.right = math.clamp(right, this.frame.left + 0.05, 1);
  }

  /** Turns the turntable by a drag of dx pixels made over dt seconds. */
  drag(dx, dt) {
    const turn = dx * 0.008;
    this.angle += turn;
    this.spin = math.clamp(turn / Math.max(dt, 1 / 120), -5, 5);
    this.idle = 0;
  }

  update(dt) {
    if (!this.active || !this.model) return;
    this.time += dt;
    this.focusTime += dt;
    this.idle += dt;
    // Spin from a fling decays; then the table turns on its own again.
    this.spin = math.damp(this.spin, 0, 2.6, dt);
    const auto = this.idle > 1.5 ? AUTO_TURN * Math.min(1, (this.idle - 1.5) / 1.5) : 0;
    this.angle += (this.spin + auto) * dt;
    this.table.rotation.y = this.angle;

    const m = this.model;
    const paint = m.materials.paint;
    const base = paint.userData.baseEmissive;
    paint.emissiveIntensity = base > 0.3 ? base * (0.85 + 0.15 * Math.sin(this.time * 3)) : base;
    for (const b of this.bars) b.mat.color.copy(b.base).multiplyScalar(0.75 + 0.25 * Math.sin(this.time * 1.4 + b.phase));

    const t = this.focusTime;
    const focus = this.focus;
    // Wheels roll while browsing wheels and trails; the pilot looks around while browsing drivers.
    const rolling = focus === 'wheels' || focus === 'trail';
    for (const w of m.wheels) w.spin.rotation.x -= (rolling ? 9 : 0) * dt;
    m.wheels[0].pivot.rotation.y = focus === 'wheels' ? Math.sin(t * 0.9) * 0.4 : 0;
    m.wheels[1].pivot.rotation.y = m.wheels[0].pivot.rotation.y;
    m.head.rotation.set(0, focus === 'driver' ? Math.sin(t * 1.1) * 0.55 : 0, 0);

    if (focus === 'victory') poseVictory(m.rig, this.victoryStyle, t, this.cfg);
    if (focus === 'trail') this.updateTrail(dt, t);
    else exhaustColor(this.trail, false, this.time, 0.9, m.materials.exhaust.color);
    if (focus === 'wreck') this.updateWreck(t);

    this.scene.updateMatrixWorld();
    this.effects.update(dt, [], this.camera, this.renderer.height * this.renderer.pixelRatio);
    this.combat.update(dt, 1, this.camera);
  }

  updateTrail(dt, t) {
    const m = this.model;
    const nitro = Math.floor(t / TRAIL_CYCLE) % 2 === 1;
    exhaustColor(this.trail, nitro, this.time, nitro ? 3.6 : 3.4, m.materials.exhaust.color);
    m.root.updateWorldMatrix(true, true);
    this.back.set(0, 0, 1).transformDirection(m.root.matrixWorld);
    const sparks = this.effects.sparks;
    for (let k = 0; k < m.exhausts.length; k++) {
      this.tmp.copy(m.exhausts[k]).applyMatrix4(m.body.matrixWorld);
      const n = this.effects.take(this.emit, k, 70, dt);
      for (let i = 0; i < n; i++) {
        const c = flameColor(this.trail, nitro, this.time, Math.random(), this.flame);
        const speed = 3 + Math.random() * 3;
        sparks.spawn(this.tmp.x, this.tmp.y, this.tmp.z,
          this.back.x * speed + (Math.random() - 0.5), (Math.random() - 0.5) + 0.3, this.back.z * speed + (Math.random() - 0.5),
          nitro
            ? { life: 0.22 + Math.random() * 0.1, size0: 0.55, size1: 0.1, r: c.r, g: c.g, b: c.b, alpha: 0.9 }
            : { life: 0.18 + Math.random() * 0.1, size0: 0.5, size1: 0.1, r: c.r, g: c.g, b: c.b, alpha: 0.9 });
      }
    }
  }

  updateWreck(t) {
    const m = this.model;
    const phase = t % WRECK_CYCLE;
    if (phase < 0.6) {
      // Back on the table with a small pop.
      m.root.visible = true;
      m.root.scale.setScalar(this.wrecked ? 0.6 + 0.4 * Math.min(1, phase / 0.25) : 1);
      if (phase > 0.3) this.wrecked = false;
    } else if (!this.wrecked) {
      this.wrecked = true;
      m.root.getWorldPosition(this.tmp);
      this.combat.explode({ pos: { x: this.tmp.x, y: this.tmp.y, z: this.tmp.z }, vel: { x: 0, z: 0 } }, this.paintColor, this.wreckStyle);
      m.root.visible = false;
      this.onSound?.('explosion');
    }
  }

  render() {
    const r = this.renderer;
    const w = r.width;
    const h = r.height;
    const cam = this.camera;
    // Centre the kart in the preview area and pull back until the table fits it.
    const previewW = Math.max(0.05, this.frame.right - this.frame.left) * w;
    const centre = ((this.frame.left + this.frame.right) / 2) * w;
    const tanHalf = Math.tan(THREE.MathUtils.degToRad(cam.fov / 2));
    const fitWide = (TABLE_RADIUS * 3.1) / (2 * tanHalf * (previewW / h));
    const fitTall = 4.6 / (2 * tanHalf);
    const dist = math.clamp(Math.max(fitWide, fitTall), 7, 18);
    cam.aspect = w / h;
    cam.setViewOffset(w, h, w / 2 - centre, 0, w, h);
    cam.position.set(Math.sin(0.35) * dist * 0.94, dist * 0.36 + 0.4, Math.cos(0.35) * dist * 0.94);
    cam.lookAt(0, 0.75, 0);
    cam.updateProjectionMatrix();
    r.render(this.scene, cam, GARAGE_LOOK);
  }

  // ------------------------------------------------------------ thumbnails

  buildThumbs() {
    const s = new THREE.Scene();
    s.add(new THREE.HemisphereLight('#c8d8ff', '#1a2040', 1.2));
    const key = new THREE.DirectionalLight('#ffffff', 1.7);
    key.position.set(-3, 5, -4);
    const rim = new THREE.DirectionalLight('#7fe9ff', 0.9);
    rim.position.set(4, 2, 3);
    s.add(key, rim);
    this.thumbScene = s;
    this.thumbCam = new THREE.PerspectiveCamera(30, THUMB_W / THUMB_H, 0.1, 50);
    this.thumbTarget = new THREE.WebGLRenderTarget(THUMB_W, THUMB_H, { samples: 4 });
    this.thumbTarget.texture.colorSpace = THREE.SRGBColorSpace;
    this.thumbPixels = new Uint8Array(THUMB_W * THUMB_H * 4);
    this.thumbCanvas = document.createElement('canvas');
    this.thumbCanvas.width = THUMB_W;
    this.thumbCanvas.height = THUMB_H;
    this.thumbs = new Map();
    this.clearColor = new THREE.Color();
  }

  /**
   * A small picture (data URL) of the kart in a look, framed for the category: the
   * whole kart, its tail for spoilers, the pilot's head for drivers. Cached.
   */
  thumbnail(look, category, vehicle = this.cfg.id) {
    const full = sanitizeLook(look);
    const cfg = VEHICLES[sanitizeVehicleId(vehicle)];
    const key = `${category}|${cfg.id}|${JSON.stringify(full)}`;
    const hit = this.thumbs?.get(key);
    if (hit) return hit;
    if (this.renderer.contextLost) return null;
    if (!this.thumbScene) this.buildThumbs();
    const paint = getCosmetic(full.paint);
    const model = createKartModel(cfg, { paint: paint.color, finish: paint.finish, look: full, envMap: this.renderer.studioEnvMap });
    this.thumbScene.add(model.root);
    const cam = this.thumbCam;
    if (category === 'driver') {
      cam.fov = 24;
      cam.position.set(-0.75, 1.25, -1.7);
      cam.lookAt(0, 0.78, 0.08);
    } else if (category === 'spoiler') {
      cam.fov = 30;
      cam.position.set(2.9, 2.3, 4.2);
      cam.lookAt(0, 0.45, 0.75);
    } else {
      cam.fov = 30;
      cam.position.set(-3.6, 2.3, -3.85);
      cam.lookAt(0, 0.0, 0);
    }
    cam.updateProjectionMatrix();

    const gl = this.renderer.renderer;
    const prevTarget = gl.getRenderTarget();
    const prevAlpha = gl.getClearAlpha();
    gl.getClearColor(this.clearColor);
    gl.setRenderTarget(this.thumbTarget);
    gl.setClearColor(0x000000, 0);
    gl.clear();
    gl.render(this.thumbScene, cam);
    gl.readRenderTargetPixels(this.thumbTarget, 0, 0, THUMB_W, THUMB_H, this.thumbPixels);
    gl.setRenderTarget(prevTarget);
    gl.setClearColor(this.clearColor, prevAlpha);
    model.dispose();

    // WebGL rows run bottom-up, and soft edges come out premultiplied: fix both.
    const ctx = this.thumbCanvas.getContext('2d');
    const img = ctx.createImageData(THUMB_W, THUMB_H);
    const row = THUMB_W * 4;
    const src = this.thumbPixels;
    for (let y = 0; y < THUMB_H; y++) {
      const from = (THUMB_H - 1 - y) * row;
      for (let i = 0; i < row; i += 4) {
        const a = src[from + i + 3];
        const k = a > 0 && a < 255 ? 255 / a : 1;
        const o = y * row + i;
        img.data[o] = Math.min(255, src[from + i] * k);
        img.data[o + 1] = Math.min(255, src[from + i + 1] * k);
        img.data[o + 2] = Math.min(255, src[from + i + 2] * k);
        img.data[o + 3] = a;
      }
    }
    ctx.putImageData(img, 0, 0);
    const url = this.thumbCanvas.toDataURL('image/png');
    this.thumbs.set(key, url);
    return url;
  }

  telemetry() {
    return {
      active: this.active,
      vehicle: this.cfg.id,
      look: this.look,
      focus: this.focus,
      visible: !!this.model?.root.visible,
      angle: this.angle,
      frame: { ...this.frame },
    };
  }
}
