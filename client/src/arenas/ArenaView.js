import * as THREE from 'three';
import { moverPose } from '@nitro/shared';
import {
  arenaMarkingsTexture, boostPadTexture, crateTextures, floorTextures, forceFieldTexture, glowTexture,
  hazardTextures, panelTextures, rampTextures,
} from '../rendering/textures.js';
import {
  bake, bar, boxBandTrims, boxFaces, boxTopTrims, colorize, merge, transform, wedgeFaces,
} from '../rendering/geometry.js';
import { createArches, createBillboards, createSkyline, createSky, createStars } from './cityscape.js';
import { Stadium } from './stadium.js';

const ACCENTS = { cyan: '#19e3ff', orange: '#ff7a1a', magenta: '#ff2bd6', lime: '#b6ff3b', yellow: '#ffc21a' };

// Neon Circuit's final colour grade: slightly cool shadows, gentle contrast, a little
// less saturation than the raw neon, and a soft vignette.
const NEON_GRADE = {
  contrast: 0.2, saturation: 0.9, lift: [0.006, 0.01, 0.024], gain: [0.99, 1.0, 1.03], vignette: 0.22,
};

/**
 * Renders an arena from the same data the physics uses, and animates its
 * moving parts from simulation time. This class draws Neon Circuit; other arenas
 * extend it (see VolcanoView) and replace build() and update().
 */
export class ArenaView {
  constructor(arena, gameRenderer) {
    this.arena = arena;
    this.scene = gameRenderer.scene;
    this.group = new THREE.Group();
    this.group.name = `arena-${arena.id}`;
    this.scene.add(this.group);
    this.time = 0;
    this.gates = new Map();
    this.movers = [];
    this.gameRenderer = gameRenderer;
    // Which capture of the renderer's environment map this arena has made (see refreshEnvironment).
    this.envVersion = null;
    // Materials with detail maps: { mat, maps(), roughness (without maps), scale (with maps), normal, ao }.
    this.detailed = [];
    // Materials that reflect the arena (not on presets without detail maps, to save the GPU).
    this.reflective = [];
    this.build(gameRenderer);
    gameRenderer.setGrade(this.grade());
  }

  /** The final colour grade for this arena. */
  grade() {
    return NEON_GRADE;
  }

  /** Where the environment probe sits: open floor, clear of the core tower. */
  envProbe() {
    return new THREE.Vector3(0, 8, 34);
  }

  /**
   * Reflects the arena in `mat`: the renderer's environment map is a capture of this
   * arena (made on its first frame).
   */
  reflect(mat, intensity) {
    mat.envMap = this.gameRenderer.envMap;
    mat.envMapIntensity = intensity;
    this.reflective.push(mat);
    return mat;
  }

  /**
   * Gives `mat` normal, roughness and occlusion maps on presets with detail maps. Without
   * them it keeps `roughness`; with them roughness comes from the map, times `scale`.
   */
  addDetail(mat, maps, { roughness = mat.roughness, scale = 1, normal = 1, ao = 1 } = {}) {
    if (maps) this.detailed.push({ mat, maps, roughness, scale, normal, ao });
    return mat;
  }

  applyDetail(preset) {
    const envMap = preset.detailMaps ? this.gameRenderer.envMap : null;
    for (const m of this.reflective) {
      if (m.envMap !== envMap) m.needsUpdate = true;
      m.envMap = envMap;
    }
    for (const d of this.detailed) {
      const m = d.mat;
      const maps = preset.detailMaps ? d.maps() : null;
      const normalMap = maps?.normal ?? null;
      // The baked cavity occlusion comes with screen-space AO (High): Medium saves the fetch.
      const aoMap = preset.ao ? (maps?.orm ?? null) : null;
      if (m.normalMap !== normalMap || m.aoMap !== aoMap) m.needsUpdate = true;
      m.normalMap = normalMap;
      m.roughnessMap = maps?.orm ?? null;
      m.aoMap = aoMap;
      m.normalScale.set(d.normal, d.normal);
      m.aoMapIntensity = d.ao;
      m.roughness = maps ? d.scale : d.roughness;
    }
    // Sharper floors at grazing angles where the GPU can afford it.
    const seen = new Set();
    for (const m of Object.values(this.mat)) {
      for (const key of ['map', 'emissiveMap', 'normalMap', 'roughnessMap']) {
        const t = m[key];
        if (!t || seen.has(t) || t.anisotropy === preset.anisotropy) continue;
        seen.add(t);
        t.anisotropy = preset.anisotropy;
        t.needsUpdate = true;
      }
    }
  }

  /**
   * Small, busy lights (the crowd, stars, drones, beams) that would only add sparkle to
   * reflections: left out of the environment capture.
   */
  envHide() {
    const s = this.stadium;
    return [s.crowd, s.searchlights.group, s.drones.group, this.stars].filter(Boolean);
  }

  /** Captures the arena into the environment map when it has none yet (or the GPU was reset). */
  refreshEnvironment() {
    const r = this.gameRenderer;
    if (this.envVersion === r.envVersion) return;
    this.envVersion = r.envVersion;
    // Karts, effects and anything else outside the arena stay out of the reflections.
    const hide = this.scene.children.filter((o) => o !== this.group).concat(this.envHide());
    r.captureEnvironment(this.scene, this.envProbe(), hide);
  }

  build(gameRenderer) {
    const arena = this.arena;
    this.mat = this.createMaterials();
    this.buildAtmosphere(gameRenderer);
    this.buildStatic();
    this.buildMarkings();
    this.buildBoostPads();
    this.buildGates();
    this.buildMovers();
    this.buildBarriers();
    this.buildCoreTower();

    const half = arena.halfSize;
    this.stars = createStars();
    this.group.add(createSky(arena.theme), this.stars, createSkyline(half), createArches(half));
    this.billboards = createBillboards(half);
    this.group.add(this.billboards);
    this.stadium = new Stadium(arena, this.billboards.userData.spots);
    this.group.add(this.stadium.group);
  }

  setPreset(preset) {
    this.stadium.setPreset(preset);
    this.applyDetail(preset);
  }

  /** Takes the arena out of the scene and frees its GPU memory (shared textures stay cached). */
  dispose(gameRenderer) {
    if (this.sun) gameRenderer.removeShadowLight(this.sun);
    this.scene.remove(this.group);
    const seen = new Set();
    this.group.traverse((o) => {
      if (o.geometry && !seen.has(o.geometry)) {
        seen.add(o.geometry);
        o.geometry.dispose();
      }
      for (const m of [].concat(o.material || [])) {
        if (seen.has(m)) continue;
        seen.add(m);
        m.dispose();
      }
      if (o.isInstancedMesh) o.dispose();
    });
    this.group = null;
  }

  /** The crowd reacts to a big moment (1 = a takedown). */
  cheer(amount) {
    this.stadium.cheer(amount);
  }

  setWave(on) {
    this.stadium.setWave(on);
  }

  createMaterials() {
    const floor = floorTextures();
    const panel = panelTextures();
    const ramp = rampTextures('ramp');
    const kicker = rampTextures('kicker');
    const hazard = hazardTextures();
    const crate = crateTextures();
    // A polished composite track that picks up the stadium's lights, brushed metal walls,
    // grippy ramps. Roughness and metalness here are the values without detail maps.
    const mats = {
      floor: new THREE.MeshStandardMaterial({
        map: floor.map, emissiveMap: floor.emissive, emissive: ACCENTS.cyan, emissiveIntensity: 0.32, roughness: 0.4, metalness: 0.12,
      }),
      platformTop: new THREE.MeshStandardMaterial({
        color: '#a9b3e0', map: floor.map, emissiveMap: floor.emissive, emissive: ACCENTS.orange, emissiveIntensity: 0.42, roughness: 0.45, metalness: 0.15,
      }),
      panel: new THREE.MeshStandardMaterial({
        map: panel.map, emissiveMap: panel.emissive, emissive: '#ffffff', emissiveIntensity: 1.6, roughness: 0.42, metalness: 0.7,
      }),
      ramp: new THREE.MeshStandardMaterial({
        map: ramp.map, emissiveMap: ramp.emissive, emissive: '#ffffff', emissiveIntensity: 1.0, roughness: 0.65, metalness: 0.15,
      }),
      kicker: new THREE.MeshStandardMaterial({
        map: kicker.map, emissiveMap: kicker.emissive, emissive: '#ffffff', emissiveIntensity: 1.15, roughness: 0.65, metalness: 0.15,
      }),
      metal: new THREE.MeshStandardMaterial({ color: '#232a48', roughness: 0.34, metalness: 0.85 }),
      hazard: new THREE.MeshStandardMaterial({
        map: hazard.map, emissiveMap: hazard.emissive, emissive: '#ffffff', emissiveIntensity: 0.4, roughness: 0.5, metalness: 0.3,
      }),
      crate: new THREE.MeshStandardMaterial({
        map: crate.map, emissiveMap: crate.emissive, emissive: ACCENTS.cyan, emissiveIntensity: 1.9, roughness: 0.45, metalness: 0.35,
      }),
      neon: new THREE.MeshBasicMaterial({ vertexColors: true }),
      pad: new THREE.MeshBasicMaterial({
        map: boostPadTexture(), color: new THREE.Color(1.6, 1.6, 1.6), transparent: true, blending: THREE.AdditiveBlending,
        depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
      }),
      forceField: new THREE.MeshBasicMaterial({
        map: forceFieldTexture(), color: ACCENTS.cyan, transparent: true, opacity: 0.09, blending: THREE.AdditiveBlending,
        depthWrite: false, side: THREE.DoubleSide,
      }),
      glow: new THREE.MeshBasicMaterial({
        map: glowTexture(), color: ACCENTS.cyan, transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending,
        depthWrite: false, side: THREE.DoubleSide,
      }),
    };
    this.reflect(mats.floor, 1.0);
    this.reflect(mats.platformTop, 0.8);
    this.reflect(mats.panel, 0.9);
    this.reflect(mats.ramp, 0.6);
    this.reflect(mats.kicker, 0.6);
    this.reflect(mats.metal, 1.0);
    this.reflect(mats.hazard, 0.6);
    this.reflect(mats.crate, 0.7);
    this.addDetail(mats.floor, floor.detail, { roughness: 0.55, scale: 1, normal: 0.55, ao: 0.9 });
    this.addDetail(mats.platformTop, floor.detail, { roughness: 0.55, scale: 1.12, normal: 0.7, ao: 0.9 });
    this.addDetail(mats.panel, panel.detail, { scale: 1, normal: 0.9, ao: 1 });
    this.addDetail(mats.ramp, ramp.detail, { scale: 1, normal: 0.8, ao: 0.8 });
    this.addDetail(mats.kicker, kicker.detail, { scale: 1, normal: 0.8, ao: 0.8 });
    this.addDetail(mats.hazard, hazard.detail, { scale: 1, normal: 0.5, ao: 0.5 });
    this.addDetail(mats.crate, crate.detail, { scale: 1, normal: 0.8, ao: 0.8 });
    return mats;
  }

  buildAtmosphere(gameRenderer) {
    const t = this.arena.theme;
    this.scene.background = new THREE.Color(t.fog);
    this.scene.fog = new THREE.FogExp2(t.fog, t.fogDensity * 1.1);

    // Night sky above, the dark track below; the floodlight banks are the key light.
    const hemi = new THREE.HemisphereLight('#6b78b4', '#18131f', 0.85);
    this.group.add(hemi);

    const sun = new THREE.DirectionalLight('#dde4ff', 2.2);
    sun.shadow.camera.left = -38;
    sun.shadow.camera.right = 38;
    sun.shadow.camera.top = 38;
    sun.shadow.camera.bottom = -38;
    sun.shadow.camera.near = 1;
    sun.shadow.camera.far = 220;
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.03;
    // Lower than straight overhead, so karts and walls throw shadows that show their shape.
    this.sunOffset = new THREE.Vector3(-54, 68, -38);
    this.sun = sun;
    this.group.add(sun, sun.target);
    gameRenderer.addShadowLight(sun);
  }

  /** Keeps the shadow map centred on what the camera is looking at. */
  focusShadows(x, z) {
    // Snap to texel-sized steps so shadows do not shimmer as the kart moves.
    const step = 76 / (this.sun.shadow.mapSize.x || 1024);
    const sx = Math.round(x / step) * step;
    const sz = Math.round(z / step) * step;
    this.sun.target.position.set(sx, 0, sz);
    this.sun.position.set(sx + this.sunOffset.x, this.sunOffset.y, sz + this.sunOffset.z);
  }

  buildStatic() {
    const buckets = { floor: [], platformTop: [], panel: [], ramp: [], kicker: [], metal: [], hazard: [] };
    const neon = [];
    const forceField = [];
    const add = (key, g) => buckets[key].push(g);

    for (const piece of this.arena.staticPieces) {
      const [x, y, z] = piece.pos;
      const yaw = piece.yaw || 0;
      if (piece.type === 'box') {
        const [w, h, l] = piece.size;
        if (piece.style === 'floor') {
          const f = boxFaces(w, h, l, { tile: 8, offset: [x, y, z] });
          add('floor', bake(f.top, transform(x, y, z, yaw)));
        } else if (piece.style === 'platform') {
          const m = transform(x, y, z, yaw);
          const f = boxFaces(w, h, l, { tile: 8, offset: [x, y, z] });
          add('platformTop', bake(f.top, m));
          add('panel', bake(f.sides, m));
          const color = ACCENTS[piece.accent] || ACCENTS.cyan;
          for (const g of boxTopTrims(w, h, l, m, 0.16)) neon.push(colorize(g, color, 2));
          for (const g of boxBandTrims(w, l, -h / 2 + h * 0.45, m, 0.1)) neon.push(colorize(g, ACCENTS.magenta, 1.8));
        } else if (piece.style === 'outerWall') {
          const vh = piece.visualHeight ?? h;
          const cy = -0.5 + vh / 2;
          const m = transform(x, cy, z, yaw);
          const f = boxFaces(w, vh, l, { tile: 4, offset: [x, cy, z] });
          add('panel', bake(f.sides, m));
          add('metal', bake(f.top, m));
          for (const g of boxTopTrims(w, vh, l, m, 0.18)) neon.push(colorize(g, ACCENTS.cyan, 1.9));
          for (const g of boxBandTrims(w, l, -vh / 2 + 1.25, m, 0.12)) neon.push(colorize(g, ACCENTS.magenta, 1.6));
          forceField.push(this.forceFieldPlane(piece, vh));
        } else if (piece.style === 'rail') {
          const m = transform(x, y, z, yaw);
          const f = boxFaces(w, h, l, { tile: 4, offset: [x, y, z] });
          add('metal', bake(f.top, m));
          add('metal', bake(f.sides, m));
          for (const g of boxTopTrims(w, h, l, m, 0.1)) neon.push(colorize(g, ACCENTS.orange, 2.4));
        }
      } else if (piece.type === 'ramp') {
        const [w, h, l] = piece.size;
        const m = transform(x, y, z, yaw);
        const f = wedgeFaces(w, h, l);
        add(piece.style === 'kicker' ? 'kicker' : 'ramp', bake(f.top, m));
        add('panel', bake(f.sides, m));
        const color = piece.style === 'kicker' ? ACCENTS.yellow : ACCENTS.orange;
        const hw = w / 2 + 0.02;
        const hl = l / 2;
        const pts = [[-hw, 0.02, hl], [-hw, h + 0.02, -hl], [hw, 0.02, hl], [hw, h + 0.02, -hl]]
          .map((p) => new THREE.Vector3(...p).applyMatrix4(m).toArray());
        neon.push(colorize(bar(pts[0], pts[1], 0.14), color, 2.6));
        neon.push(colorize(bar(pts[2], pts[3], 0.14), color, 2.6));
        neon.push(colorize(bar(pts[1], pts[3], 0.14), color, 2.6));
      } else if (piece.type === 'cylinder') {
        this.buildCylinder(piece, add, neon);
      }
    }

    for (const [key, list] of Object.entries(buckets)) {
      if (!list.length) continue;
      const mesh = new THREE.Mesh(merge(list), this.mat[key]);
      mesh.name = `static-${key}`;
      mesh.receiveShadow = true;
      mesh.castShadow = key !== 'floor';
      this.group.add(mesh);
    }
    this.neonMesh = new THREE.Mesh(merge(neon), this.mat.neon);
    this.neonMesh.name = 'static-neon';
    this.group.add(this.neonMesh);

    const ff = new THREE.Mesh(merge(forceField), this.mat.forceField);
    ff.name = 'force-field';
    ff.renderOrder = 5;
    this.group.add(ff);
  }

  /** A translucent hex wall above an outer wall, on the side facing the arena. */
  forceFieldPlane(piece, visualHeight) {
    const [x, , z] = piece.pos;
    const [w, h, l] = piece.size;
    const top = piece.pos[1] + h / 2;
    const height = top - (visualHeight - 0.5);
    const alongX = w >= l;
    const length = alongX ? w : l;
    const thickness = alongX ? l : w;
    const g = new THREE.PlaneGeometry(length, height);
    const uv = g.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * (length / 9), uv.getY(i) * (height / 7.8));
    // Normal of the inner face: the local axis across the wall, pointing at the arena centre.
    const yaw = piece.yaw || 0;
    const across = alongX ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(1, 0, 0);
    across.applyAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
    if (across.x * -x + across.z * -z < 0) across.negate();
    const cx = x + across.x * (thickness / 2 + 0.05);
    const cz = z + across.z * (thickness / 2 + 0.05);
    const m = new THREE.Matrix4().lookAt(new THREE.Vector3(0, 0, 0), across.clone().negate(), new THREE.Vector3(0, 1, 0));
    m.setPosition(cx, visualHeight - 0.5 + height / 2, cz);
    return bake(g, m);
  }

  buildCylinder(piece, add, neon) {
    const [x, y, z] = piece.pos;
    const { radius: r, height: h, style } = piece;
    if (style === 'coreTower') return; // built separately with animation
    if (style === 'pylon') {
      const R = r / Math.cos(Math.PI / 8);
      add('metal', bake(new THREE.CylinderGeometry(R * 0.96, R, h, 8), transform(x, y, z, Math.PI / 8)));
      const ringColors = [ACCENTS.cyan, ACCENTS.magenta];
      for (let i = 0; i < 3; i++) {
        const ring = new THREE.TorusGeometry(R * 1.01, 0.09, 4, 8);
        ring.rotateX(Math.PI / 2);
        ring.rotateY(Math.PI / 8);
        neon.push(colorize(bake(ring, transform(x, y - h / 2 + 1.2 + i * 1.7, z)), ringColors[i % 2], 2.6));
      }
      const cap = new THREE.CylinderGeometry(R * 0.55, R * 0.7, 0.35, 8);
      neon.push(colorize(bake(cap, transform(x, y + h / 2 + 0.17, z)), ACCENTS.cyan, 3));
    } else if (style === 'lightPost') {
      add('metal', bake(new THREE.CylinderGeometry(r * 0.8, r, h, 8), transform(x, y, z)));
      neon.push(colorize(bake(new THREE.IcosahedronGeometry(r * 0.7, 0), transform(x, y + h / 2 + 0.35, z)), ACCENTS.orange, 3));
    } else if (style === 'sweeperPost') {
      add('hazard', bake(new THREE.CylinderGeometry(r, r * 1.05, h, 10), transform(x, y, z)));
      const ring = new THREE.TorusGeometry(r * 1.06, 0.1, 4, 16);
      ring.rotateX(Math.PI / 2);
      neon.push(colorize(bake(ring, transform(x, y + h / 2 - 0.2, z)), ACCENTS.orange, 2.8));
    } else {
      add('metal', bake(new THREE.CylinderGeometry(r, r, h, 12), transform(x, y, z)));
    }
  }

  buildMarkings() {
    const arena = this.arena;
    const half = arena.halfSize + 2;
    const tex = arenaMarkingsTexture(arena.id, half, (ctx, toPx, scale) => {
      const line = (pts, color, width, dash = []) => {
        ctx.strokeStyle = color;
        ctx.lineWidth = width * scale;
        ctx.setLineDash(dash.map((d) => d * scale));
        ctx.beginPath();
        pts.forEach(([px, pz], i) => {
          const [cx, cy] = toPx(px, pz);
          if (i === 0) ctx.moveTo(cx, cy);
          else ctx.lineTo(cx, cy);
        });
        ctx.closePath();
        ctx.stroke();
      };
      const circle = (cx, cz, radius, color, width, dash = []) => {
        const [px, py] = toPx(cx, cz);
        ctx.strokeStyle = color;
        ctx.lineWidth = width * scale;
        ctx.setLineDash(dash.map((d) => d * scale));
        ctx.beginPath();
        ctx.arc(px, py, radius * scale, 0, Math.PI * 2);
        ctx.stroke();
      };
      // Track border following the chamfered walls: red and white kerbs with an orange line inside.
      const b = arena.halfSize - 3.5;
      const c = 15;
      const border = [[-b + c, -b], [b - c, -b], [b, -b + c], [b, b - c], [b - c, b], [-b + c, b], [-b, b - c], [-b, -b + c]];
      line(border, 'rgba(226,232,246,0.82)', 1.1);
      line(border, 'rgba(214,32,52,0.92)', 1.1, [2, 2]);
      const bi = b - 1.1;
      const ci = c - 0.45;
      line([[-bi + ci, -bi], [bi - ci, -bi], [bi, -bi + ci], [bi, bi - ci], [bi - ci, bi], [-bi + ci, bi], [-bi, bi - ci], [-bi, -bi + ci]], 'rgba(255,122,26,0.9)', 0.22);
      // Lane guides through the north and south fields
      for (const lz of [-66, 66]) {
        line([[-70, lz - 6], [70, lz - 6]], 'rgba(25,227,255,0.45)', 0.25, [3, 3]);
        line([[-70, lz + 6], [70, lz + 6]], 'rgba(25,227,255,0.45)', 0.25, [3, 3]);
      }
      // Plaza rings
      circle(0, 0, 21, 'rgba(25,227,255,0.85)', 0.45);
      circle(0, 0, 24, 'rgba(25,227,255,0.5)', 0.25, [2, 2]);
      // Sweeper danger zones
      for (const m of arena.movers) {
        if (m.type !== 'sweeper') continue;
        circle(m.pivot[0], m.pivot[2], m.armLength / 2 + 0.6, 'rgba(255,122,26,0.9)', 0.5, [1.5, 1]);
        circle(m.pivot[0], m.pivot[2], m.armLength / 2 + 1.4, 'rgba(255,43,214,0.55)', 0.2);
      }
      // Slider tracks
      for (const m of arena.movers) {
        if (m.type !== 'slider') continue;
        const [mx, , mz] = m.pos;
        const ext = m.amplitude + m.size[2] / 2;
        line([[mx - 2, mz - ext], [mx + 2, mz - ext], [mx + 2, mz + ext], [mx - 2, mz + ext]], 'rgba(255,122,26,0.7)', 0.3, [1, 1]);
      }
      // Pylon blocks
      for (const s of [-1, 1]) {
        const cx = 31 * s;
        line([[cx - 9, cx - 9], [cx + 9, cx - 9], [cx + 9, cx + 9], [cx - 9, cx + 9]], 'rgba(255,43,214,0.7)', 0.3);
      }
      // Starting grid marks
      for (const sp of arena.spawns) circle(sp.x, sp.z, 2.4, 'rgba(182,255,59,0.6)', 0.2);
      // Floor lettering
      ctx.setLineDash([]);
      ctx.fillStyle = 'rgba(25,227,255,0.5)';
      ctx.textAlign = 'center';
      ctx.font = `italic 900 ${5 * scale}px "Segoe UI", Arial, sans-serif`;
      const [nx, ny] = toPx(0, -75.5);
      ctx.fillText('NEON CIRCUIT', nx, ny);
      ctx.save();
      const [sx, sy] = toPx(0, 75.5);
      ctx.translate(sx, sy);
      ctx.rotate(Math.PI);
      ctx.fillStyle = 'rgba(255,122,26,0.5)';
      ctx.fillText('NITRO MAYHEM', 0, 0);
      ctx.restore();
    });
    const g = new THREE.PlaneGeometry(half * 2, half * 2);
    g.rotateX(-Math.PI / 2);
    // Unlit: the plane covers the whole floor, so lighting it would shade the floor twice.
    const mat = new THREE.MeshBasicMaterial({
      map: tex, transparent: true, depthWrite: false, color: new THREE.Color(1.05, 1.05, 1.05),
      polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
    });
    const mesh = new THREE.Mesh(g, mat);
    mesh.position.y = 0.01;
    mesh.name = 'markings';
    mesh.renderOrder = 1;
    this.group.add(mesh);
  }

  buildBoostPads(accent = ACCENTS.cyan) {
    const parts = [];
    const frames = [];
    for (const pad of this.arena.boostPads) {
      const [w, l] = pad.size;
      const g = new THREE.PlaneGeometry(w, l);
      g.rotateX(-Math.PI / 2);
      const uv = g.attributes.uv;
      for (let i = 0; i < uv.count; i++) uv.setY(i, uv.getY(i) * (l / 4.5));
      const m = transform(pad.pos[0], pad.pos[1] + 0.03, pad.pos[2], pad.yaw);
      parts.push(bake(g, m));
      const hw = w / 2;
      const hl = l / 2;
      const corners = [[-hw, 0.05, -hl], [hw, 0.05, -hl], [hw, 0.05, hl], [-hw, 0.05, hl]].map((p) => new THREE.Vector3(...p).applyMatrix4(m).toArray());
      for (let i = 0; i < 4; i++) frames.push(colorize(bar(corners[i], corners[(i + 1) % 4], 0.12), accent, 2.8));
    }
    if (!parts.length) return;
    this.padMesh = new THREE.Mesh(merge(parts), this.mat.pad);
    this.padMesh.renderOrder = 2;
    this.padMesh.name = 'boost-pads';
    this.group.add(this.padMesh, new THREE.Mesh(merge(frames), this.mat.neon));
  }

  buildGates({ ring: ringColor = ACCENTS.cyan, arcs = ACCENTS.orange } = {}) {
    this.gateColor = ringColor;
    const ringGeo = new THREE.TorusGeometry(1, 0.055, 6, 48);
    const arcGeo = new THREE.TorusGeometry(1.14, 0.035, 4, 24, Math.PI / 2.2);
    const discGeo = new THREE.CircleGeometry(0.96, 32);
    const arcMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(arcs).multiplyScalar(2.4) });
    for (const gate of this.arena.gates) {
      const group = new THREE.Group();
      group.position.set(...gate.pos);
      group.rotation.y = gate.yaw;
      group.scale.setScalar(gate.radius);
      const ringMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(ringColor).multiplyScalar(2) });
      const ring = new THREE.Mesh(ringGeo, ringMat);
      const spinner = new THREE.Group();
      for (let i = 0; i < 3; i++) {
        const arc = new THREE.Mesh(arcGeo, arcMat);
        arc.rotation.z = (i * Math.PI * 2) / 3;
        spinner.add(arc);
      }
      const disc = new THREE.Mesh(discGeo, this.mat.glow.clone());
      disc.material.opacity = 0.22;
      disc.material.color.set(ringColor);
      // Beam down to the floor so the floating gate reads as anchored
      const beamHeight = Math.max(0.5, gate.pos[1] - gate.radius);
      const beam = new THREE.Mesh(
        new THREE.CylinderGeometry(0.05, 0.05, beamHeight / gate.radius, 6, 1, true),
        new THREE.MeshBasicMaterial({ color: ringColor, transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false }),
      );
      beam.position.y = -1 - beamHeight / gate.radius / 2;
      group.add(ring, spinner, disc, beam);
      this.group.add(group);
      this.gates.set(gate.id, { group, ring, ringMat, spinner, disc, flash: 0, def: gate });
    }
  }

  flashGate(id) {
    const g = this.gates.get(id);
    if (g) g.flash = 1;
  }

  buildMovers() {
    this.movers = [];
    for (const def of this.arena.movers) {
      const group = new THREE.Group();
      if (def.type === 'slider') {
        const [w, h, l] = def.size;
        const body = new THREE.Mesh(new THREE.BoxGeometry(w, h, l), this.mat.hazard);
        body.castShadow = true;
        body.receiveShadow = true;
        const trims = boxTopTrims(w, h, l, new THREE.Matrix4(), 0.14).map((g) => colorize(g, ACCENTS.orange, 3));
        trims.push(...boxBandTrims(w, l, -h / 2 + 0.3, new THREE.Matrix4(), 0.12).map((g) => colorize(g, ACCENTS.magenta, 2.4)));
        group.add(body, new THREE.Mesh(merge(trims), this.mat.neon));
      } else if (def.type === 'sweeper') {
        const arm = new THREE.Mesh(new THREE.BoxGeometry(def.armLength, def.armHeight, def.armThickness), this.mat.hazard);
        arm.castShadow = true;
        const tipGeo = new THREE.BoxGeometry(0.5, def.armHeight + 0.2, def.armThickness + 0.2);
        const tips = [-1, 1].map((s) => colorize(bake(tipGeo.clone(), transform((def.armLength / 2) * s, 0, 0)), '#ff3355', 3.2));
        const strip = colorize(new THREE.BoxGeometry(def.armLength, 0.12, def.armThickness + 0.06).translate(0, def.armHeight / 2, 0), ACCENTS.orange, 2.6);
        group.add(arm, new THREE.Mesh(merge([...tips, strip]), this.mat.neon));
      }
      this.group.add(group);
      this.movers.push({ def, group, pose: { x: 0, y: 0, z: 0, yaw: 0 } });
    }
  }

  buildBarriers() {
    const barriers = this.arena.barriers;
    const total = barriers.reduce((n, b) => n + b.cols * b.rows, 0);
    if (!total) return;
    const [bw, bh, bd] = barriers[0].block;
    this.barrierMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(bw - 0.02, bh - 0.01, bd), this.mat.crate, total);
    this.barrierMesh.castShadow = true;
    this.barrierMesh.receiveShadow = true;
    this.barrierMesh.name = 'barriers';
    this.barrierMesh.frustumCulled = false;
    this.group.add(this.barrierMesh);
    this.barrierMatrix = new THREE.Matrix4();
    this.barrierPos = new THREE.Vector3();
    this.barrierQuat = new THREE.Quaternion();
    this.barrierScale = new THREE.Vector3(1, 1, 1);
    this.barrierSynced = false;
  }

  buildCoreTower() {
    const piece = this.arena.staticPieces.find((p) => p.style === 'coreTower');
    if (!piece) return;
    const base = piece.pos[1] - piece.height / 2;
    const tower = new THREE.Group();
    tower.position.set(piece.pos[0], base, piece.pos[2]);
    const r = piece.radius;
    const metal = this.mat.metal;
    const plinth = new THREE.Mesh(new THREE.CylinderGeometry(r * 1.02, r * 1.06, 1.2, 12), this.mat.panel);
    plinth.position.y = 0.6;
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.5, r * 0.82, 10, 6), metal);
    shaft.position.y = 6.2;
    const crown = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.95, r * 0.55, 1.2, 6), metal);
    crown.position.y = 11.6;
    for (const m of [plinth, shaft, crown]) {
      m.castShadow = true;
      m.receiveShadow = true;
    }
    const neon = [];
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      neon.push(colorize(bar([Math.cos(a) * r * 0.8, 1.3, Math.sin(a) * r * 0.8], [Math.cos(a) * r * 0.5, 11.1, Math.sin(a) * r * 0.5], 0.12), ACCENTS.cyan, 3));
    }
    const ringA = new THREE.TorusGeometry(r * 1.04, 0.12, 4, 24);
    ringA.rotateX(Math.PI / 2);
    neon.push(colorize(bake(ringA, transform(0, 1.22, 0)), ACCENTS.orange, 3));
    tower.add(plinth, shaft, crown, new THREE.Mesh(merge(neon), this.mat.neon));

    const core = new THREE.Mesh(
      new THREE.IcosahedronGeometry(1.5, 0),
      new THREE.MeshStandardMaterial({ color: '#ff9a3a', emissive: '#ff6a1a', emissiveIntensity: 2.6, flatShading: true, roughness: 0.3 }),
    );
    core.position.y = 15;
    const orbitA = new THREE.Mesh(new THREE.TorusGeometry(3.1, 0.09, 6, 48), new THREE.MeshBasicMaterial({ color: new THREE.Color(ACCENTS.cyan).multiplyScalar(2.8) }));
    const orbitB = new THREE.Mesh(new THREE.TorusGeometry(3.6, 0.07, 6, 48), new THREE.MeshBasicMaterial({ color: new THREE.Color(ACCENTS.magenta).multiplyScalar(2.6) }));
    orbitA.position.y = 15;
    orbitB.position.y = 15;
    const beam = new THREE.Mesh(
      new THREE.CylinderGeometry(0.5, 1.6, 90, 16, 1, true),
      new THREE.MeshBasicMaterial({ color: ACCENTS.cyan, transparent: true, opacity: 0.09, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }),
    );
    beam.position.y = 15 + 45;
    tower.add(core, orbitA, orbitB, beam);
    this.group.add(tower);
    this.tower = { group: tower, core, orbitA, orbitB };
  }

  /** Pads, moving obstacles and gates: the parts every arena animates the same way. */
  updateCommon(dt, simTime, player) {
    this.refreshEnvironment();
    const t = this.time;
    this.mat.pad.map.offset.y -= dt * 1.6;
    for (const m of this.movers) {
      moverPose(m.def, simTime, m.pose);
      m.group.position.set(m.pose.x, m.pose.y, m.pose.z);
      m.group.rotation.y = m.pose.yaw;
    }
    for (const g of this.gates.values()) {
      const cooling = player?.gateCooldowns.has(g.def.id);
      g.spinner.rotation.z += dt * (cooling ? 0.4 : 1.6);
      g.flash = Math.max(0, g.flash - dt * 2.5);
      const pulse = 1 + Math.sin(t * 3 + g.def.pos[0]) * 0.04 + g.flash * 0.35;
      g.ring.scale.setScalar(pulse);
      g.ringMat.color.set(cooling ? '#4a3a2b' : this.gateColor).multiplyScalar(cooling ? 1 : 2 + g.flash * 3);
      g.disc.material.opacity = cooling ? 0.05 : 0.18 + g.flash * 0.5;
    }
  }

  /** Animates the arena. simTime drives obstacles so they match physics exactly. */
  update(dt, simTime, sim, player) {
    this.time += dt;
    const t = this.time;
    this.mat.forceField.map.offset.x += dt * 0.02;
    this.mat.forceField.map.offset.y += dt * 0.05;
    this.updateCommon(dt, simTime, player);

    if (this.tower) {
      const { core, orbitA, orbitB } = this.tower;
      core.rotation.y += dt * 0.8;
      core.rotation.x += dt * 0.3;
      core.position.y = 15 + Math.sin(t * 1.4) * 0.5;
      orbitA.rotation.x = t * 0.7;
      orbitA.rotation.y = t * 0.4;
      orbitB.rotation.x = -t * 0.5 + 1;
      orbitB.rotation.z = t * 0.6;
    }

    for (const holder of this.billboards.userData.holders) {
      const s = holder.userData.screen;
      s.material.color.setScalar(1.12 + Math.sin(t * 7 + holder.position.x) * 0.06 + (Math.random() < 0.004 ? -0.8 : 0));
    }
    this.billboards.userData.ticker.map.offset.x += dt * 0.08;
    this.stadium.update(dt, t);

    if (this.barrierMesh && sim) this.syncBarriers(sim);
  }

  syncBarriers(sim) {
    let i = 0;
    let dirty = false;
    for (const barrier of sim.arenaPhysics.barriers) {
      for (const block of barrier.blocks) {
        const body = block.body;
        if (this.barrierSynced && body.isSleeping() && !block.viewDirty) {
          i += 1;
          continue;
        }
        const p = body.translation();
        const q = body.rotation();
        this.barrierPos.set(p.x, p.y, p.z);
        this.barrierQuat.set(q.x, q.y, q.z, q.w);
        this.barrierMatrix.compose(this.barrierPos, this.barrierQuat, this.barrierScale);
        this.barrierMesh.setMatrixAt(i, this.barrierMatrix);
        block.viewDirty = !body.isSleeping();
        dirty = true;
        i += 1;
      }
    }
    this.barrierSynced = true;
    if (dirty) this.barrierMesh.instanceMatrix.needsUpdate = true;
  }

  /** Marks every barrier block for a redraw (after a reset teleports sleeping blocks). */
  invalidateBarriers() {
    this.barrierSynced = false;
  }
}
