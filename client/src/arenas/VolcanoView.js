import * as THREE from 'three';
import { lavaZoneAt, liftState, math, ventState } from '@nitro/shared';
import { ArenaView } from './ArenaView.js';
import {
  arenaMarkingsTexture, boostPadTexture, forceFieldTexture, glowTexture,
} from '../rendering/textures.js';
import {
  bankTextures, basaltTextures, lavaNoiseTexture, paverTextures, puffTexture, rockTextures, steelFloorTextures,
  steelPanelTextures, tileTextures, volcanoRampTextures, warningStripeTexture,
} from '../rendering/volcanoTextures.js';
import {
  bake, bar, boxBandTrims, boxFaces, boxTopTrims, colorize, merge, transform, wedgeFaces,
} from '../rendering/geometry.js';
import { createBillboards, createSky } from './cityscape.js';
import { Stadium } from './stadium.js';

const V = {
  lava: '#ff5a14', ember: '#ffb22a', orange: '#ff7a1a', yellow: '#ffd21a', red: '#ff3d1a', green: '#5dff8a', white: '#fff1d6',
};

// Volcano Core's final colour grade: warm, smoky shadows, firm contrast, highlights held
// back a little so the lava stays the brightest thing on screen.
const VOLCANO_GRADE = {
  contrast: 0.24, saturation: 0.88, lift: [0.022, 0.01, 0.004], gain: [1.02, 0.985, 0.94], vignette: 0.26,
};

/** Multiplies a geometry's UVs, so a texture tiles in metres. */
function scaleUv(g, su, sv) {
  const uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * su, uv.getY(i) * sv);
  return g;
}

/** A stable random number for a vertex position, so duplicated seam vertices move together. */
function vertexHash(x, y, z, seed) {
  const s = Math.sin(Math.round(x * 50) * 12.9898 + Math.round(y * 50) * 78.233 + Math.round(z * 50) * 37.719 + seed * 4.123) * 43758.5453;
  return s - Math.floor(s);
}

/**
 * A craggy rock: a lathe of `profile` ([radius, height] from the base up) with every
 * vertex pushed in or out a little, so the silhouette is rough. UVs are in metres.
 */
function rockMass(profile, sides, seed, jitter = 0.35) {
  const g = new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), sides);
  const pos = g.attributes.position;
  const top = profile[profile.length - 1][1];
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const r = Math.hypot(x, z);
    const h = vertexHash(x, y, z, seed);
    // The base keeps its radius (the collider is a cylinder); higher up, more jitter.
    const k = y < 0.4 ? 0.3 : 1;
    if (r > 0.01) {
      const s = 1 + ((h - 0.5) * 2 * jitter * k) / Math.max(r, 1);
      pos.setX(i, x * s);
      pos.setZ(i, z * s);
    }
    if (y > 0.4 && y < top - 0.01) pos.setY(i, y + (vertexHash(z, x, y, seed + 1) - 0.5) * jitter * 1.2);
  }
  const circumference = Math.PI * 2 * profile[0][0];
  scaleUv(g, circumference / 4, top / 4);
  return g;
}

/**
 * A rough basalt column: a cylinder whose sides and top are jittered a little (by
 * `jitter` metres), with UVs in metres for a 4 m texture.
 */
function rockColumn(radius, height, sides, seed, { jitter = 0.2, taper = 0.05, rings = 3, dome = 0.25 } = {}) {
  const g = new THREE.CylinderGeometry(radius * (1 - taper), radius * (1 + taper * 0.5), height, sides, rings);
  const pos = g.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const r = Math.hypot(x, z);
    const h = vertexHash(x, y, z, seed);
    if (r > 0.01) {
      const s = 1 + ((h - 0.5) * 2 * jitter) / radius;
      pos.setX(i, x * s);
      pos.setZ(i, z * s);
    }
    if (y > height / 2 - 0.01) pos.setY(i, y + (r < 0.01 ? dome : (h - 0.5) * dome));
  }
  scaleUv(g, (Math.PI * 2 * radius) / 4, height / 4);
  g.computeVertexNormals();
  return g;
}

function lavaUniforms(boost = 1) {
  const u = THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
    uTime: { value: 0 },
    uBoost: { value: boost },
    uDark: { value: new THREE.Color(0.09, 0.018, 0.009) },
    uMid: { value: new THREE.Color(1.05, 0.22, 0.03) },
    uHot: { value: new THREE.Color(2.3, 0.9, 0.15) },
    uNoise: { value: null },
  }]);
  // Set after the merge: merging would clone the texture into a second GPU upload.
  u.uNoise.value = lavaNoiseTexture();
  return u;
}

/**
 * Molten lava: two scrolling layers of noise give drifting crust plates with glowing
 * seams between them. Shaded in world space, so every lava surface lines up; a
 * vertical surface (the reactor's column) flows upwards instead.
 */
function lavaMaterial(boost = 1, { vertical = false } = {}) {
  return new THREE.ShaderMaterial({
    uniforms: lavaUniforms(boost),
    defines: vertical ? { VERTICAL: '' } : {},
    fog: true,
    vertexShader: /* glsl */ `
      #include <fog_pars_vertex>
      varying vec3 vWorld;
      void main() {
        vec4 world = modelMatrix * vec4(position, 1.0);
        vWorld = world.xyz;
        vec4 mvPosition = viewMatrix * world;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */ `
      #include <fog_pars_fragment>
      uniform sampler2D uNoise;
      uniform float uTime;
      uniform float uBoost;
      uniform vec3 uDark;
      uniform vec3 uMid;
      uniform vec3 uHot;
      varying vec3 vWorld;
      void main() {
        #ifdef VERTICAL
          vec2 p = vec2((vWorld.x + vWorld.z) * 1.3, vWorld.y * 2.2 - uTime * 1.2);
        #else
          vec2 p = vWorld.xz;
        #endif
        float flow = texture2D(uNoise, p * 0.017 + vec2(uTime * 0.005, uTime * 0.0035)).r;
        vec2 q = p * 0.03 + vec2(-uTime * 0.004, uTime * 0.006) + (flow - 0.5) * 0.6;
        float cells = texture2D(uNoise, q).g;
        float fine = texture2D(uNoise, p * 0.16 - vec2(uTime * 0.025, uTime * 0.018)).b;
        // Dark crust plates drift on the cooler parts; between them the lava runs hot.
        float cool = smoothstep(0.4, 0.78, flow + (fine - 0.5) * 0.3);
        float plate = smoothstep(0.2, 0.45, cells) * cool;
        float seam = (1.0 - smoothstep(0.0, 0.22, cells)) * (1.0 - cool * 0.5);
        vec3 molten = mix(uMid, uHot, clamp(seam + (1.0 - cool) * fine * 0.5, 0.0, 1.0));
        vec3 c = mix(molten, uDark, plate * 0.8);
        c *= (0.9 + 0.1 * sin(uTime * 1.3 + flow * 7.0)) * uBoost;
        gl_FragColor = vec4(c, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
  });
}

/** The eruption column of a vent: streaks of fire rising and fading with height. */
function eruptionMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: { uNoise: { value: lavaNoiseTexture() }, uTime: { value: 0 }, uIntensity: { value: 0 } },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vNormal;
      varying vec3 vView;
      void main() {
        vUv = uv;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vNormal = normalize(normalMatrix * normal);
        vView = normalize(-mv.xyz);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D uNoise;
      uniform float uTime;
      uniform float uIntensity;
      varying vec2 vUv;
      varying vec3 vNormal;
      varying vec3 vView;
      void main() {
        float a1 = texture2D(uNoise, vec2(vUv.x * 2.0, vUv.y * 0.7 - uTime * 1.4)).r;
        float a2 = texture2D(uNoise, vec2(vUv.x * 3.0 + 0.37, vUv.y * 1.3 - uTime * 2.2)).b;
        float fade = pow(1.0 - vUv.y, 1.6);
        float facing = abs(dot(normalize(vNormal), normalize(vView)));
        float a = uIntensity * fade * smoothstep(0.3, 0.8, a1 * 0.6 + a2 * 0.6) * (0.3 + 0.7 * facing);
        vec3 col = mix(vec3(1.2, 0.22, 0.03), vec3(4.0, 1.7, 0.4), a2 * fade);
        gl_FragColor = vec4(col, clamp(a, 0.0, 1.0));
        #include <colorspace_fragment>
      }`,
  });
}

/**
 * Camera-facing puffs (smoke, steam) in one instanced draw. Each puff loops: it rises
 * by `rise`, drifts with the wind, grows and fades. Everything moves on the GPU.
 */
function createPuffs(puffs, { glow = '#ff6a2a', opacity = 1, wind = [1, 0] } = {}) {
  const base = new THREE.PlaneGeometry(1, 1);
  const geo = new THREE.InstancedBufferGeometry();
  geo.index = base.index;
  geo.setAttribute('position', base.attributes.position);
  geo.setAttribute('uv', base.attributes.uv);
  const n = puffs.length;
  const centre = new Float32Array(n * 3);
  const params = new Float32Array(n * 4);
  const color = new Float32Array(n * 3);
  const c = new THREE.Color();
  puffs.forEach((p, i) => {
    centre.set(p.pos, i * 3);
    params.set([p.size, p.speed, p.rise, p.phase], i * 4);
    c.set(p.color);
    color.set([c.r, c.g, c.b], i * 3);
  });
  geo.setAttribute('aCentre', new THREE.InstancedBufferAttribute(centre, 3));
  geo.setAttribute('aParams', new THREE.InstancedBufferAttribute(params, 4));
  geo.setAttribute('aColor', new THREE.InstancedBufferAttribute(color, 3));
  geo.instanceCount = n;
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uMap: { value: puffTexture() }, uTime: { value: 0 }, uOpacity: { value: opacity },
      uGlow: { value: new THREE.Color(glow) }, uWind: { value: new THREE.Vector2(...wind) },
    },
    transparent: true,
    depthWrite: false,
    vertexShader: /* glsl */ `
      attribute vec3 aCentre;
      attribute vec4 aParams;
      attribute vec3 aColor;
      uniform float uTime;
      uniform vec3 uGlow;
      uniform vec2 uWind;
      varying vec2 vUv;
      varying vec3 vColor;
      varying float vAlpha;
      void main() {
        float life = fract(uTime * aParams.y + aParams.w);
        vec3 c = aCentre + vec3(uWind.x, 1.0, uWind.y) * vec3(life * aParams.z * 0.6, life * aParams.z, life * aParams.z * 0.6);
        float size = aParams.x * (0.45 + life * 0.9);
        float ang = aParams.w * 6.2831 + life * 0.8;
        vec2 corner = mat2(cos(ang), sin(ang), -sin(ang), cos(ang)) * position.xy * size;
        vec4 mv = modelViewMatrix * vec4(c, 1.0);
        mv.xy += corner;
        gl_Position = projectionMatrix * mv;
        vUv = uv;
        vColor = mix(uGlow, aColor, smoothstep(0.0, 0.35, life));
        vAlpha = smoothstep(0.0, 0.12, life) * (1.0 - smoothstep(0.55, 1.0, life));
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D uMap;
      uniform float uOpacity;
      varying vec2 vUv;
      varying vec3 vColor;
      varying float vAlpha;
      void main() {
        vec4 t = texture2D(uMap, vUv);
        gl_FragColor = vec4(vColor, t.a * vAlpha * uOpacity);
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = 7;
  return mesh;
}

/** Embers drifting up out of the lava: GPU-animated points over the whole arena. */
function createEmbers(count, rand) {
  const pos = new Float32Array(count * 3);
  const seed = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) {
    // Most embers rise from the moat and the streams, some from anywhere.
    let x;
    let z;
    const r = rand();
    if (r < 0.55) {
      const a = rand() * Math.PI * 2;
      const d = 21 + rand() * 11;
      x = Math.cos(a) * d;
      z = Math.sin(a) * d;
    } else if (r < 0.75) {
      x = (32 + rand() * 44) * (rand() < 0.5 ? 1 : -1);
      z = x > 0 ? 14 + rand() * 8 : -22 + rand() * 8;
    } else {
      x = (rand() - 0.5) * 170;
      z = (rand() - 0.5) * 170;
    }
    pos.set([x, 0, z], i * 3);
    seed.set([rand(), 0.025 + rand() * 0.05, rand(), rand()], i * 4);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 4));
  const mat = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uSize: { value: 220 } },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      attribute vec4 aSeed;
      uniform float uTime;
      uniform float uSize;
      varying float vAlpha;
      void main() {
        float life = fract(uTime * aSeed.y + aSeed.w);
        vec3 p = position;
        p.y = -0.5 + life * (18.0 + aSeed.z * 22.0);
        p.x += sin(uTime * 0.7 + aSeed.w * 31.0) * 2.0 * life;
        p.z += cos(uTime * 0.6 + aSeed.z * 23.0) * 2.0 * life;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_PointSize = max(1.0, uSize * (0.12 + aSeed.x * 0.16) / -mv.z);
        gl_Position = projectionMatrix * mv;
        vAlpha = smoothstep(0.0, 0.06, life) * (1.0 - life) * (0.6 + 0.4 * sin(uTime * 9.0 + aSeed.w * 50.0));
      }`,
    fragmentShader: /* glsl */ `
      varying float vAlpha;
      void main() {
        float d = length(gl_PointCoord - 0.5) * 2.0;
        float a = (1.0 - d * d) * vAlpha;
        if (a <= 0.0) discard;
        gl_FragColor = vec4(vec3(3.2, 1.1, 0.25) * a, a);
        #include <colorspace_fragment>
      }`,
  });
  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  points.renderOrder = 8;
  points.name = 'embers';
  return points;
}

/**
 * Renders Volcano Core: a basalt floor around a lava moat, the reactor in the Core,
 * lift bridges, crumbling tiles and magma vents, inside a caldera with a live volcano
 * on the horizon. Animated from simulation time so it matches the physics exactly.
 */
export class VolcanoView extends ArenaView {
  grade() {
    return VOLCANO_GRADE;
  }

  envHide() {
    return [...super.envHide(), this.embers, this.plumes];
  }

  /** Over the basalt outside the moat, so the lava and the Core both show in reflections. */
  envProbe() {
    return new THREE.Vector3(0, 8, 45);
  }

  build(gameRenderer) {
    const arena = this.arena;
    this.mat = this.createMaterials();
    this.rand = math.seededRandom(arena.id.length * 977);
    this.buildAtmosphere(gameRenderer);
    this.buildStatic();
    this.buildLava();
    this.buildMarkings();
    this.buildBoostPads(V.orange);
    this.buildGates({ ring: V.orange, arcs: V.yellow });
    this.buildMovers();
    this.buildCrumblers();
    this.buildVents();
    this.buildReactor();
    this.buildBackdrop();

    const half = arena.halfSize;
    this.billboards = createBillboards(half, 'volcano', '#2a2421');
    this.group.add(this.billboards);
    this.stadium = new Stadium(arena, this.billboards.userData.spots, 'volcano');
    this.group.add(this.stadium.group);
  }

  setPreset(preset) {
    super.setPreset(preset);
    this.embers.visible = preset.id !== 'low';
    this.plumes.visible = preset.id !== 'low';
  }

  createMaterials() {
    const basalt = basaltTextures();
    const rock = rockTextures();
    const bank = bankTextures();
    const steel = steelFloorTextures();
    const panel = steelPanelTextures();
    const ramp = volcanoRampTextures('ramp');
    const kicker = volcanoRampTextures('kicker');
    const pavers = paverTextures();
    // Rough volcanic stone with hot seams, sooty gunmetal, worn steel decks. Roughness and
    // metalness here are the values without detail maps.
    const mats = {
      floor: new THREE.MeshStandardMaterial({
        map: basalt.map, emissiveMap: basalt.emissive, emissive: '#ffffff', emissiveIntensity: 0.7, roughness: 0.88, metalness: 0.03,
      }),
      coreFloor: new THREE.MeshStandardMaterial({
        map: steel.map, emissiveMap: steel.emissive, emissive: '#ffffff', emissiveIntensity: 1.0, roughness: 0.48, metalness: 0.7,
      }),
      rock: new THREE.MeshStandardMaterial({
        map: rock.map, emissiveMap: rock.emissive, emissive: '#ffffff', emissiveIntensity: 1, roughness: 0.92, metalness: 0.02, flatShading: true,
      }),
      bank: new THREE.MeshStandardMaterial({
        map: bank.map, emissiveMap: bank.emissive, emissive: '#ffffff', emissiveIntensity: 1.4, roughness: 0.9, metalness: 0.02,
      }),
      panel: new THREE.MeshStandardMaterial({
        map: panel.map, emissiveMap: panel.emissive, emissive: '#ffffff', emissiveIntensity: 1.5, roughness: 0.5, metalness: 0.7,
      }),
      ramp: new THREE.MeshStandardMaterial({
        map: ramp.map, emissiveMap: ramp.emissive, emissive: '#ffffff', emissiveIntensity: 1.0, roughness: 0.6, metalness: 0.45,
      }),
      kicker: new THREE.MeshStandardMaterial({
        map: kicker.map, emissiveMap: kicker.emissive, emissive: '#ffffff', emissiveIntensity: 1.15, roughness: 0.6, metalness: 0.45,
      }),
      metal: new THREE.MeshStandardMaterial({ color: '#3a3d46', roughness: 0.42, metalness: 0.8 }),
      bridge: new THREE.MeshStandardMaterial({ map: pavers.map, roughness: 0.85, metalness: 0.03 }),
      stripes: new THREE.MeshStandardMaterial({
        map: warningStripeTexture(), emissiveMap: warningStripeTexture(), emissive: '#ffffff', emissiveIntensity: 0.25, roughness: 0.6, metalness: 0.3,
      }),
      neon: new THREE.MeshBasicMaterial({ vertexColors: true }),
      backdropGlow: new THREE.MeshBasicMaterial({ vertexColors: true, fog: false }),
      pad: new THREE.MeshBasicMaterial({
        map: boostPadTexture(V.orange), color: new THREE.Color(1.6, 1.6, 1.6), transparent: true, blending: THREE.AdditiveBlending,
        depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
      }),
      forceField: new THREE.MeshBasicMaterial({
        map: forceFieldTexture('rgba(255, 255, 255, 0.9)'), color: V.orange, transparent: true, opacity: 0.07,
        blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
      }),
      glow: new THREE.MeshBasicMaterial({
        map: glowTexture(), color: V.orange, transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending,
        depthWrite: false, side: THREE.DoubleSide,
      }),
    };
    this.reflect(mats.floor, 0.5);
    this.reflect(mats.coreFloor, 1.0);
    this.reflect(mats.rock, 0.35);
    this.reflect(mats.bank, 0.35);
    this.reflect(mats.panel, 0.9);
    this.reflect(mats.ramp, 0.7);
    this.reflect(mats.kicker, 0.7);
    this.reflect(mats.metal, 1.0);
    this.reflect(mats.bridge, 0.4);
    this.addDetail(mats.floor, basalt.detail, { scale: 1, normal: 1, ao: 1 });
    this.addDetail(mats.coreFloor, steel.detail, { scale: 1, normal: 0.8, ao: 0.9 });
    this.addDetail(mats.rock, rock.detail, { scale: 1, normal: 1.1, ao: 1 });
    this.addDetail(mats.bank, bank.detail, { scale: 1, normal: 1, ao: 1 });
    this.addDetail(mats.panel, panel.detail, { scale: 1, normal: 0.9, ao: 1 });
    this.addDetail(mats.ramp, ramp.detail, { scale: 1, normal: 0.8, ao: 0.8 });
    this.addDetail(mats.kicker, kicker.detail, { scale: 1, normal: 0.8, ao: 0.8 });
    this.addDetail(mats.bridge, pavers.detail, { scale: 1, normal: 1, ao: 1 });
    return mats;
  }

  buildAtmosphere(gameRenderer) {
    const t = this.arena.theme;
    this.scene.background = new THREE.Color(t.fog);
    this.scene.fog = new THREE.FogExp2(t.fog, t.fogDensity * 1.15);
    // Smoke-filtered light from above; from below, the glow of the lava.
    this.group.add(new THREE.HemisphereLight('#a8826e', '#9a3a12', 0.85));
    // A low, warm key through the smoke, like a sun setting behind the caldera rim.
    const sun = new THREE.DirectionalLight('#ffc993', 2.1);
    sun.shadow.camera.left = -38;
    sun.shadow.camera.right = 38;
    sun.shadow.camera.top = 38;
    sun.shadow.camera.bottom = -38;
    sun.shadow.camera.near = 1;
    sun.shadow.camera.far = 220;
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.03;
    this.sunOffset = new THREE.Vector3(56, 60, -42);
    this.sun = sun;
    this.group.add(sun, sun.target);
    gameRenderer.addShadowLight(sun);
  }

  /** The x or z extent of the lava gap that a crossing at (x, z) spans, along the given axis. */
  lavaSpan(x, z, axis) {
    const zone = lavaZoneAt(this.arena.lava, x, z);
    if (!zone) return null;
    return axis === 'x' ? [zone.x0, zone.x1] : [zone.z0, zone.z1];
  }

  buildStatic() {
    const buckets = {
      floor: [], coreFloor: [], rock: [], bank: [], panel: [], ramp: [], kicker: [], metal: [], bridge: [],
    };
    const neon = [];
    const forceField = [];
    const add = (key, g) => buckets[key].push(g);

    for (const piece of this.arena.staticPieces) {
      const [x, y, z] = piece.pos;
      const yaw = piece.yaw || 0;
      if (piece.type === 'box') {
        const [w, h, l] = piece.size;
        const m = transform(x, y, z, yaw);
        if (piece.style === 'floor') {
          const f = boxFaces(w, h, l, { tile: 8, offset: [x, y, z] });
          add('floor', bake(f.top, m));
          add('rock', bake(boxFaces(w, h, l, { tile: 4, offset: [x, y, z] }).sides, m));
        } else if (piece.style === 'coreFloor') {
          const f = boxFaces(w, h, l, { tile: 8, offset: [x, y, z] });
          add('coreFloor', bake(f.top, m));
          add('panel', bake(f.sides, m));
        } else if (piece.style === 'outerWall') {
          const vh = piece.visualHeight ?? h;
          const cy = -0.5 + vh / 2;
          const wm = transform(x, cy, z, yaw);
          const f = boxFaces(w, vh, l, { tile: 4, offset: [x, cy, z] });
          add('panel', bake(f.sides, wm));
          add('metal', bake(f.top, wm));
          for (const g of boxTopTrims(w, vh, l, wm, 0.18)) neon.push(colorize(g, V.orange, 2));
          for (const g of boxBandTrims(w, l, -vh / 2 + 1.25, wm, 0.12)) neon.push(colorize(g, V.yellow, 1.5));
          forceField.push(this.forceFieldPlane(piece, vh));
        } else if (piece.style === 'deck') {
          const f = boxFaces(w, h, l, { tile: 4, offset: [x, y, z] });
          add('coreFloor', bake(f.top, m));
          add('panel', bake(f.sides, m));
          for (const g of boxTopTrims(w, h, l, m, 0.14)) neon.push(colorize(g, V.yellow, 2.2));
          for (const g of boxBandTrims(w, l, -h / 2 + h * 0.5, m, 0.1)) neon.push(colorize(g, V.orange, 1.8));
        } else if (piece.style === 'rail') {
          const f = boxFaces(w, h, l, { tile: 4, offset: [x, y, z] });
          add('metal', bake(f.top, m));
          add('metal', bake(f.sides, m));
          for (const g of boxTopTrims(w, h, l, m, 0.1)) neon.push(colorize(g, V.orange, 2.4));
        } else if (piece.style === 'bridge') {
          this.buildBridge(piece, add, neon);
        }
        // lavaBed: under the lava, never seen.
      } else if (piece.type === 'ramp') {
        const [w, h, l] = piece.size;
        const m = transform(x, y, z, yaw);
        const f = wedgeFaces(w, h, l);
        if (piece.style === 'bank') {
          add('bank', bake(scaleUv(f.top, w / 4, 1), m));
          add('rock', bake(f.sides, m));
          continue;
        }
        add(piece.style === 'kicker' ? 'kicker' : 'ramp', bake(f.top, m));
        add('panel', bake(f.sides, m));
        const color = piece.style === 'kicker' ? V.yellow : V.orange;
        const hw = w / 2 + 0.02;
        const hl = l / 2;
        const pts = [[-hw, 0.02, hl], [-hw, h + 0.02, -hl], [hw, 0.02, hl], [hw, h + 0.02, -hl]]
          .map((p) => new THREE.Vector3(...p).applyMatrix4(m).toArray());
        neon.push(colorize(bar(pts[0], pts[1], 0.14), color, 2.6));
        neon.push(colorize(bar(pts[2], pts[3], 0.14), color, 2.6));
        neon.push(colorize(bar(pts[1], pts[3], 0.14), color, 2.6));
      } else if (piece.type === 'cylinder') {
        if (piece.style === 'sentinel') this.buildSentinel(piece, add, neon);
        else if (piece.style === 'rock') this.buildOutcrop(piece, add);
        // reactor: built with its animation in buildReactor.
      }
    }

    // Crater lips round the magma vents: low enough to drive over.
    for (const vent of this.arena.vents) {
      // Outside in, so the faces look up.
      const lip = new THREE.LatheGeometry([
        new THREE.Vector2(vent.radius * 1.32, -0.02), new THREE.Vector2(vent.radius * 1.18, 0.12), new THREE.Vector2(vent.radius * 1.02, 0.26),
        new THREE.Vector2(vent.radius * 0.9, 0.16), new THREE.Vector2(vent.radius * 0.8, -0.05),
      ], 20);
      const pos = lip.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        const h = vertexHash(pos.getX(i), pos.getY(i), pos.getZ(i), 7);
        if (pos.getY(i) > 0.1) pos.setY(i, pos.getY(i) + (h - 0.5) * 0.12);
      }
      scaleUv(lip, 6, 1);
      lip.computeVertexNormals();
      add('rock', bake(lip, transform(vent.pos[0], vent.pos[1], vent.pos[2])));
    }

    for (const [key, list] of Object.entries(buckets)) {
      if (!list.length) continue;
      const mesh = new THREE.Mesh(merge(list), this.mat[key]);
      mesh.name = `static-${key}`;
      mesh.receiveShadow = true;
      mesh.castShadow = key !== 'floor' && key !== 'coreFloor' && key !== 'bank';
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

  /** A stone bridge over a stream. Only the span over the lava is drawn, so it never overlaps the floor. */
  buildBridge(piece, add, neon) {
    const [x, y, z] = piece.pos;
    const [w, h, l] = piece.size;
    const span = this.lavaSpan(x, z, 'z') || [z - l / 2, z + l / 2];
    const z0 = Math.max(z - l / 2, span[0]);
    const z1 = Math.min(z + l / 2, span[1]);
    const len = z1 - z0;
    const cz = (z0 + z1) / 2;
    const m = transform(x, y, cz);
    const f = boxFaces(w, h, len, { tile: 4, offset: [x, y, cz] });
    add('bridge', bake(f.top, m));
    add('rock', bake(f.sides, m));
    const top = y + h / 2 + 0.02;
    for (const s of [-1, 1]) {
      neon.push(colorize(bar([x + s * (w / 2 - 0.05), top, z0 - 0.5], [x + s * (w / 2 - 0.05), top, z1 + 0.5], 0.14), V.yellow, 2.2));
    }
  }

  /** The Four Sentinels: huge basalt formations in the moat corners, veined with magma. */
  buildSentinel(piece, add, neon) {
    const [x, y, z] = piece.pos;
    const { radius: r, height: h } = piece;
    const seed = Math.round(x * 3 + z * 7);
    const rand = math.seededRandom(Math.abs(seed) + 11);
    const base = y - h / 2;
    // Full radius up to well above a kart's roof, then the mass shoulders in.
    const mass = rockMass([[r + 0.15, 0], [r + 0.1, 3.4], [r * 0.9, 4.8], [r * 0.74, 6.2], [r * 0.5, h + 0.6], [0, h + 0.9]], 11, seed, 0.6);
    add('rock', bake(mass, transform(x, base, z, rand() * 6)));
    const top = base + h;
    // Basalt columns crowd the top, tallest towards the arena's middle.
    const inward = Math.atan2(-z, -x);
    for (let i = 0; i < 8; i++) {
      const a = inward + (rand() - 0.5) * 3.4;
      const d = rand() * r * 0.55;
      const cr = 1.3 + rand() * 1.3;
      const ch = 2.5 + rand() * 4.5 + (Math.cos(a - inward) > 0.3 ? 3 : 0);
      const cx = x + Math.cos(a) * d;
      const cz = z + Math.sin(a) * d;
      add('rock', bake(rockColumn(cr, ch, 6, seed + i * 17, { jitter: 0.1, taper: 0.12, rings: 1, dome: 0.3 }), transform(cx, top + ch / 2 - 1.2, cz, rand() * 6)));
    }
    // A glowing fissure ring where the formation meets the lava.
    const ring = new THREE.TorusGeometry(r + 0.05, 0.12, 3, 40);
    ring.rotateX(Math.PI / 2);
    neon.push(colorize(bake(ring, transform(x, this.arena.lava.surface + 0.06, z)), V.lava, 2.4));
  }

  /** A basalt outcrop in the outer ring: a column with a couple of smaller ones on top. */
  buildOutcrop(piece, add) {
    const [x, y, z] = piece.pos;
    const { radius: r, height: h } = piece;
    const seed = Math.round(x * 5 - z * 3);
    const rand = math.seededRandom(Math.abs(seed) + 5);
    const base = y - h / 2;
    const mass = rockMass([[r + 0.1, 0], [r + 0.05, 1.8], [r * 0.86, h * 0.62], [r * 0.6, h * 0.9], [r * 0.3, h + 0.3], [0, h + 0.4]], 8, seed, 0.4);
    add('rock', bake(mass, transform(x, base, z, rand() * 6)));
    const top = base + h;
    for (let i = 0; i < 3; i++) {
      const a = rand() * Math.PI * 2;
      const d = rand() * r * 0.45;
      const cr = r * (0.3 + rand() * 0.22);
      const ch = 1.2 + rand() * 2.8;
      add('rock', bake(rockColumn(cr, ch, 6, seed + i * 13, { jitter: 0.08, taper: 0.12, rings: 1, dome: 0.2 }), transform(x + Math.cos(a) * d, top + ch / 2 - 1, z + Math.sin(a) * d, rand() * 6)));
    }
  }

  buildLava() {
    const parts = [];
    const lava = this.arena.lava;
    for (const zn of lava.zones) {
      const w = zn.x1 - zn.x0;
      const l = zn.z1 - zn.z0;
      const g = new THREE.PlaneGeometry(w, l);
      g.rotateX(-Math.PI / 2);
      parts.push(bake(g, transform((zn.x0 + zn.x1) / 2, lava.surface, (zn.z0 + zn.z1) / 2)));
    }
    this.lavaMat = lavaMaterial(1);
    const mesh = new THREE.Mesh(merge(parts), this.lavaMat);
    mesh.name = 'lava';
    this.group.add(mesh);
  }

  buildMarkings() {
    const arena = this.arena;
    const half = arena.halfSize + 2;
    const tex = arenaMarkingsTexture(arena.id, half, (ctx, toPx, scale) => {
      const path = (pts, color, width, dash = [], closed = false) => {
        ctx.strokeStyle = color;
        ctx.lineWidth = width * scale;
        ctx.setLineDash(dash.map((d) => d * scale));
        ctx.beginPath();
        pts.forEach(([px, pz], i) => {
          const [cx, cy] = toPx(px, pz);
          if (i === 0) ctx.moveTo(cx, cy);
          else ctx.lineTo(cx, cy);
        });
        if (closed) ctx.closePath();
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
      const chevron = (cx, cz, dir, size, color) => {
        // dir: unit vector the chevron points along
        const [dx, dz] = dir;
        const px = -dz;
        const pz = dx;
        path([[cx - dx * size + px * size, cz - dz * size + pz * size], [cx, cz], [cx - dx * size - px * size, cz - dz * size - pz * size]], color, 0.45);
      };
      const hazard = 'rgba(255,194,26,0.85)';
      const amber = 'rgba(255,122,26,0.85)';
      // Track border following the chamfered walls
      const b = arena.halfSize - 3.5;
      const c = 15;
      path([[-b + c, -b], [b - c, -b], [b, -b + c], [b, b - c], [b - c, b], [-b + c, b], [-b, b - c], [-b, -b + c]], amber, 0.4, [], true);

      // Brink of the moat, outside and inside, broken where a lift or a tile bridge
      // crosses (those sink, and paint must not float above the lava).
      const gaps = (from, to, cuts) => {
        const segs = [];
        let start = from;
        for (const [a, bb] of [...cuts].sort((p, q) => p[0] - q[0])) {
          if (a > start) segs.push([start, a]);
          start = Math.max(start, bb);
        }
        if (to > start) segs.push([start, to]);
        return segs;
      };
      const lifts = arena.movers.filter((m) => m.type === 'lift');
      const OUTER = 32.7;
      const INNER = 19.3;
      for (const s of [-1, 1]) {
        for (const e of [OUTER, INNER]) {
          // North/south edges (z = ±e), cut at the tile bridges on that side.
          const tileCuts = arena.crumblers
            .filter((cr) => Math.sign(cr.tiles[0].pos[2]) === s)
            .map((cr) => [cr.tiles[0].pos[0] - 4, cr.tiles[0].pos[0] + 4]);
          for (const [a, bb] of gaps(-e, e, tileCuts)) path([[a, s * e], [bb, s * e]], hazard, 0.35, [1.4, 0.9]);
          // East/west edges (x = ±e), cut at the lifts and, outside, where a stream joins.
          const cuts = lifts.filter((m) => Math.sign(m.pos[0]) === s).map((m) => [m.pos[2] - m.size[2] / 2 - 0.6, m.pos[2] + m.size[2] / 2 + 0.6]);
          if (e === OUTER) {
            for (const zn of arena.lava.zones) {
              if (s > 0 ? zn.x0 >= 31.9 : zn.x1 <= -31.9) cuts.push([zn.z0 - 0.7, zn.z1 + 0.7]);
            }
          }
          for (const [a, bb] of gaps(-e, e, cuts)) path([[s * e, a], [s * e, bb]], hazard, 0.35, [1.4, 0.9]);
        }
      }
      // Banks of the streams, broken at the bridges.
      for (const zn of arena.lava.zones) {
        if (Math.min(Math.abs(zn.x0), Math.abs(zn.x1)) < 31.9) continue;
        const bridges = arena.staticPieces
          .filter((p) => p.style === 'bridge' && p.pos[0] > zn.x0 && p.pos[0] < zn.x1)
          .map((p) => [p.pos[0] - p.size[0] / 2 - 0.4, p.pos[0] + p.size[0] / 2 + 0.4]);
        const inner = Math.abs(zn.x0) < Math.abs(zn.x1) ? zn.x0 : zn.x1;
        const outer = inner === zn.x0 ? zn.x1 : zn.x0;
        const lo = Math.min(inner, outer);
        const hi = Math.max(inner, outer);
        for (const e of [zn.z0 - 0.7, zn.z1 + 0.7]) {
          for (const [a, bb] of gaps(lo + (inner === lo ? 0.7 : 0), hi - (inner === hi ? 0.7 : 0), bridges)) path([[a, e], [bb, e]], hazard, 0.35, [1.4, 0.9]);
        }
        const endX = outer + Math.sign(outer) * 0.7;
        path([[endX, zn.z0 - 0.7], [endX, zn.z1 + 0.7]], hazard, 0.35, [1.4, 0.9]);
      }
      // Lift approaches: chevrons on both sides pointing onto the lift.
      for (const m of lifts) {
        const s = Math.sign(m.pos[0]);
        for (let k = 0; k < 3; k++) {
          chevron(m.pos[0] + s * (m.size[0] / 2 + 2.5 + k * 1.6), m.pos[2], [-s, 0], 1.6, 'rgba(255,210,26,0.75)');
          chevron(m.pos[0] - s * (m.size[0] / 2 + 2.5 + k * 1.6), m.pos[2], [s, 0], 1.6, 'rgba(255,210,26,0.75)');
        }
      }
      // Tile bridges: warning triangles at both ends.
      for (const cr of arena.crumblers) {
        const tiles = cr.tiles;
        const x = tiles[0].pos[0];
        const zs = tiles.map((t) => t.pos[2]);
        for (const zEnd of [Math.min(...zs) - 4.6, Math.max(...zs) + 4.6]) {
          path([[x - 1.8, zEnd + 1.4], [x, zEnd - 1.6], [x + 1.8, zEnd + 1.4]], 'rgba(255,61,26,0.85)', 0.35, [], true);
        }
      }
      // Magma vents
      for (const v of arena.vents) {
        circle(v.pos[0], v.pos[2], v.radius + 2.6, 'rgba(255,61,26,0.8)', 0.4, [1.2, 0.8]);
        circle(v.pos[0], v.pos[2], v.radius + 3.4, 'rgba(255,122,26,0.4)', 0.2);
      }
      // The Core: rings round the reactor
      circle(0, 0, 8.5, amber, 0.4);
      circle(0, 0, 11, 'rgba(255,122,26,0.45)', 0.25, [2, 1.5]);
      // Starting grid marks
      for (const sp of arena.spawns) circle(sp.x, sp.z, 2.4, 'rgba(255,210,26,0.6)', 0.2);
      // Floor lettering
      ctx.setLineDash([]);
      ctx.fillStyle = 'rgba(255,122,26,0.55)';
      ctx.textAlign = 'center';
      ctx.font = `italic 900 ${5 * scale}px "Segoe UI", Arial, sans-serif`;
      const [nx, ny] = toPx(28, -75.5);
      ctx.fillText('VOLCANO CORE', nx, ny);
      ctx.save();
      const [sx, sy] = toPx(-28, 75.5);
      ctx.translate(sx, sy);
      ctx.rotate(Math.PI);
      ctx.fillStyle = 'rgba(255,210,26,0.5)';
      ctx.fillText('NITRO MAYHEM', 0, 0);
      ctx.restore();
    });
    const g = new THREE.PlaneGeometry(half * 2, half * 2);
    g.rotateX(-Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({
      map: tex, transparent: true, depthWrite: false, color: new THREE.Color(1.5, 1.5, 1.5),
      polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
    });
    const mesh = new THREE.Mesh(g, mat);
    mesh.position.y = 0.01;
    mesh.name = 'markings';
    mesh.renderOrder = 1;
    this.group.add(mesh);
  }

  /** Lift bridges: a steel deck with rails, warning stripes and status lights. */
  buildMovers() {
    this.movers = [];
    for (const def of this.arena.movers) {
      if (def.type !== 'lift') continue;
      const [w, h, l] = def.size;
      const group = new THREE.Group();
      // Only the span over the lava is drawn as deck: the ends that rest on the floor
      // would fight with it.
      const span = this.lavaSpan(def.pos[0], def.pos[2], 'x') || [def.pos[0] - w / 2, def.pos[0] + w / 2];
      const x0 = Math.max(def.pos[0] - w / 2, span[0]) - def.pos[0];
      const x1 = Math.min(def.pos[0] + w / 2, span[1]) - def.pos[0];
      const dw = x1 - x0;
      const cx = (x0 + x1) / 2;
      const deck = boxFaces(dw, h, l, { tile: 4, offset: [def.pos[0] + cx, 0, def.pos[2]] });
      const deckTop = new THREE.Mesh(bake(deck.top, transform(cx, 0, 0)), this.mat.coreFloor);
      const sides = [bake(deck.sides, transform(cx, 0, 0))];
      // Stripes across both ends of the deck
      for (const s of [-1, 1]) {
        const g = new THREE.PlaneGeometry(1.1, l - 0.7);
        g.rotateX(-Math.PI / 2);
        scaleUv(g, 1, (l - 0.7) / 2);
        sides.push(bake(g, transform(cx + s * (dw / 2 - 0.6), h / 2 + 0.012, 0)));
      }
      const striped = new THREE.Mesh(merge(sides), this.mat.stripes);
      const { height: rh, thickness: rt } = def.rail;
      const rails = [];
      const lamps = [];
      for (const s of [-1, 1]) {
        const rz = s * (l / 2 - rt / 2);
        const f = boxFaces(w, rh, rt, { tile: 4 });
        const m = transform(0, h / 2 + rh / 2, rz);
        rails.push(bake(f.top, m), bake(f.sides, m));
        lamps.push(bake(new THREE.BoxGeometry(w - 0.6, 0.08, rt + 0.04), transform(0, h / 2 + rh + 0.04, rz)));
        // Posts at both ends of each rail
        for (const e of [-1, 1]) rails.push(bake(new THREE.BoxGeometry(0.5, rh + 0.25, rt + 0.15), transform(e * (w / 2 - 0.25), h / 2 + (rh + 0.25) / 2, rz)));
      }
      const railMesh = new THREE.Mesh(merge(rails), this.mat.metal);
      const lampMat = new THREE.MeshBasicMaterial({ color: V.green });
      const lampMesh = new THREE.Mesh(merge(lamps), lampMat);
      for (const mesh of [deckTop, striped, railMesh]) {
        mesh.castShadow = true;
        mesh.receiveShadow = true;
      }
      group.add(deckTop, striped, railMesh, lampMesh);
      this.group.add(group);

      // Signal lamps set in the floor at both approaches; they light with the rails.
      const signals = [];
      for (const s of [-1, 1]) {
        const ex = def.pos[0] + s * (w / 2 + 0.9);
        for (let k = -1; k <= 1; k++) signals.push(bake(new THREE.BoxGeometry(0.8, 0.05, 1.6), transform(ex, 0.02, def.pos[2] + k * 2.4)));
      }
      const signalMesh = new THREE.Mesh(merge(signals), lampMat);
      signalMesh.name = `lift-signals-${def.id}`;
      this.group.add(signalMesh);
      this.movers.push({ def, group, lampMat, pose: { x: 0, y: 0, z: 0, yaw: 0 } });
    }
  }

  /** Crumbling tiles: one instanced mesh; a tile's crack glow rides in its instance colour. */
  buildCrumblers() {
    this.tiles = [];
    const crumblers = this.arena.crumblers || [];
    const count = crumblers.reduce((n, c) => n + c.tiles.length, 0);
    if (!count) return;
    const t = tileTextures();
    const mat = new THREE.MeshStandardMaterial({
      map: t.map, emissiveMap: t.emissive, emissive: '#ffffff', emissiveIntensity: 1, roughness: 0.85, metalness: 0.05,
    });
    // Instance colour sets the glow, not the albedo.
    mat.onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <color_fragment>', '')
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
#ifdef USE_INSTANCING_COLOR
totalEmissiveRadiance *= vColor.r;
#endif`);
    };
    mat.customProgramCacheKey = () => 'volcano-tile';
    const geo = new THREE.BoxGeometry(1, 1, 1);
    this.tileMesh = new THREE.InstancedMesh(geo, mat, count);
    this.tileMesh.name = 'crumble-tiles';
    this.tileMesh.castShadow = true;
    this.tileMesh.receiveShadow = true;
    this.tileMesh.frustumCulled = false;
    this.tileMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    let i = 0;
    crumblers.forEach((c, ci) => {
      const x = c.tiles[0].pos[0];
      const zs = c.tiles.map((tile) => tile.pos[2]);
      const span = this.lavaSpan(x, (Math.min(...zs) + Math.max(...zs)) / 2, 'z');
      c.tiles.forEach((tile, ti) => {
        const [tx, ty, tz] = tile.pos;
        const [w, h, l] = tile.size;
        // Clip to the lava gap (the end tiles reach onto the floor) and leave a seam.
        let z0 = tz - l / 2 + 0.05;
        let z1 = tz + l / 2 - 0.05;
        if (span) {
          z0 = Math.max(z0, span[0] + 0.02);
          z1 = Math.min(z1, span[1] - 0.02);
        }
        const rand = math.seededRandom(31 + i * 7);
        this.tiles.push({
          index: i, crumbler: ci, tile: ti, home: new THREE.Vector3(tx, ty, (z0 + z1) / 2),
          scale: new THREE.Vector3(w - 0.08, h, z1 - z0), tilt: [(rand() - 0.5) * 0.6, (rand() - 0.5) * 0.4], seed: rand() * 10,
        });
        i += 1;
      });
    });
    this.tileTmp = { m: new THREE.Matrix4(), q: new THREE.Quaternion(), e: new THREE.Euler(), p: new THREE.Vector3(), c: new THREE.Color() };
    this.updateTiles(null);
    this.group.add(this.tileMesh);
  }

  /** Magma vents: a molten mouth, a warning ring and an eruption column each. */
  buildVents() {
    this.vents = [];
    // The warning ring lies just outside the crater lip (which reaches 1.32 radii).
    const ringGeo = new THREE.RingGeometry(1, 1.1, 40);
    ringGeo.rotateX(-Math.PI / 2);
    const columnGeo = new THREE.CylinderGeometry(1.5, 3.2, 14, 16, 1, true);
    columnGeo.translate(0, 7, 0);
    for (const def of this.arena.vents) {
      const [x, y, z] = def.pos;
      const mouthMat = lavaMaterial(0.8);
      mouthMat.uniforms.uTime = this.lavaMat.uniforms.uTime;
      const mouth = new THREE.Mesh(new THREE.CircleGeometry(def.radius * 0.84, 24), mouthMat);
      mouth.rotation.x = -Math.PI / 2;
      mouth.position.set(x, y + 0.03, z);
      const ringMat = new THREE.MeshBasicMaterial({
        color: V.yellow, transparent: true, opacity: 0.2, blending: THREE.AdditiveBlending, depthWrite: false,
        polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
      });
      const ring = new THREE.Mesh(ringGeo, ringMat);
      ring.position.set(x, y + 0.04, z);
      ring.scale.setScalar(def.radius * 1.34);
      ring.renderOrder = 2;
      const colMat = eruptionMaterial();
      colMat.uniforms.uTime = this.lavaMat.uniforms.uTime;
      const column = new THREE.Mesh(columnGeo, colMat);
      column.position.set(x, y, z);
      column.renderOrder = 6;
      column.visible = false;
      this.group.add(mouth, ring, column);
      this.vents.push({ def, mouthMat, ringMat, ring, column, colMat });
    }
  }

  /** The reactor in the Core: a magma column in a steel cage, and a molten heart floating above. */
  buildReactor() {
    const piece = this.arena.staticPieces.find((p) => p.style === 'reactor');
    if (!piece) return;
    const base = piece.pos[1] - piece.height / 2;
    const r = piece.radius;
    const tower = new THREE.Group();
    tower.position.set(piece.pos[0], base, piece.pos[2]);
    const plinth = new THREE.Mesh(new THREE.CylinderGeometry(r * 1.0, r * 1.04, 1.4, 12), this.mat.panel);
    plinth.position.y = 0.7;
    const crown = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.98, r * 0.8, 1.3, 12), this.mat.panel);
    crown.position.y = piece.height - 0.65;
    const struts = [];
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      struts.push(bake(new THREE.BoxGeometry(0.5, piece.height - 2.6, 0.5), transform(Math.cos(a) * r * 0.93, piece.height / 2, Math.sin(a) * r * 0.93, -a)));
    }
    for (const y of [3.4, 5.6]) {
      const band = new THREE.TorusGeometry(r * 0.95, 0.16, 4, 24);
      band.rotateX(Math.PI / 2);
      struts.push(bake(band, transform(0, y, 0)));
    }
    const cage = new THREE.Mesh(merge(struts), this.mat.metal);
    for (const m of [plinth, crown, cage]) {
      m.castShadow = true;
      m.receiveShadow = true;
    }
    // The magma column inside the cage
    const columnMat = lavaMaterial(1.6, { vertical: true });
    columnMat.uniforms.uTime = this.lavaMat.uniforms.uTime;
    const column = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.72, r * 0.72, piece.height - 2.6, 16, 1, true), columnMat);
    column.position.y = piece.height / 2;
    const neon = [];
    for (const y of [1.42, piece.height - 1.32]) {
      const ring = new THREE.TorusGeometry(r * 1.03, 0.12, 4, 24);
      ring.rotateX(Math.PI / 2);
      neon.push(colorize(bake(ring, transform(0, y, 0)), V.orange, 3));
    }
    tower.add(plinth, crown, cage, column, new THREE.Mesh(merge(neon), this.mat.neon));

    const heartY = piece.height + 5.5;
    const heart = new THREE.Mesh(
      new THREE.IcosahedronGeometry(1.7, 1),
      new THREE.MeshStandardMaterial({ color: '#ff8a3a', emissive: '#ff5a14', emissiveIntensity: 3, flatShading: true, roughness: 0.4 }),
    );
    heart.position.y = heartY;
    const orbitA = new THREE.Mesh(new THREE.TorusGeometry(3.2, 0.09, 6, 48), new THREE.MeshBasicMaterial({ color: new THREE.Color(V.yellow).multiplyScalar(2.6) }));
    const orbitB = new THREE.Mesh(new THREE.TorusGeometry(3.7, 0.07, 6, 48), new THREE.MeshBasicMaterial({ color: new THREE.Color(V.red).multiplyScalar(2.6) }));
    orbitA.position.y = heartY;
    orbitB.position.y = heartY;
    const beam = new THREE.Mesh(
      new THREE.CylinderGeometry(0.6, 1.8, 90, 16, 1, true),
      new THREE.MeshBasicMaterial({ color: V.orange, transparent: true, opacity: 0.1, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }),
    );
    beam.position.y = heartY + 45;
    tower.add(heart, orbitA, orbitB, beam);
    this.group.add(tower);
    this.tower = { group: tower, core: heart, orbitA, orbitB, heartY };
  }

  /** The caldera round the arena, the volcano on the horizon, the plant's chimneys and the embers. */
  buildBackdrop() {
    const rand = this.rand;
    this.group.add(createSky(this.arena.theme));

    // Caldera walls: one ring of mountains, coloured in the vertices (no lighting).
    const N = 160;
    const jag = Array.from({ length: N }, () => rand());
    const crest = (i) => {
      const a = (i / N) * Math.PI * 2;
      return 62 + 26 * Math.sin(3 * a + 1.3) + 16 * Math.sin(7 * a + 0.4) + 9 * Math.sin(13 * a + 2.1) + jag[i % N] * 12;
    };
    const rings = [
      (i) => [150, -1],
      (i) => [192 + 10 * Math.sin((i / N) * Math.PI * 10), crest(i) * 0.42],
      (i) => [236 + 16 * Math.sin((i / N) * Math.PI * 8 + 1), crest(i)],
      (i) => [330, crest(i) * 0.5],
      (i) => [520, crest(i) * 0.12],
    ];
    const shade = [
      new THREE.Color('#4a1a0c'), new THREE.Color('#2a120c'), new THREE.Color('#3b1a12'), new THREE.Color('#1c0d09'), new THREE.Color('#1a0b08'),
    ];
    const pos = [];
    const col = [];
    const idx = [];
    for (let i = 0; i <= N; i++) {
      const a = (i / N) * Math.PI * 2;
      rings.forEach((ring, k) => {
        const [r, y] = ring(i % N);
        pos.push(Math.cos(a) * r, y, Math.sin(a) * r);
        const c = shade[k].clone().multiplyScalar(0.8 + jag[(i * 7 + k) % N] * 0.4);
        if (k === 2) c.lerp(new THREE.Color('#7a3018'), 0.25 + jag[i % N] * 0.25); // the rim catches the glow
        col.push(c.r, c.g, c.b);
      });
    }
    const R = rings.length;
    for (let i = 0; i < N; i++) {
      for (let k = 0; k < R - 1; k++) {
        const a = i * R + k;
        const b = (i + 1) * R + k;
        idx.push(a, a + 1, b, b, a + 1, b + 1);
      }
    }
    const calderaGeo = new THREE.BufferGeometry();
    calderaGeo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    calderaGeo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    calderaGeo.setIndex(idx);
    const caldera = new THREE.Mesh(calderaGeo, new THREE.MeshBasicMaterial({ vertexColors: true, fog: false, side: THREE.DoubleSide }));
    caldera.name = 'caldera';
    caldera.renderOrder = -5;

    // The caldera floor between the stadium and the walls.
    const groundGeo = new THREE.RingGeometry(90, 160, 64, 1);
    groundGeo.rotateX(-Math.PI / 2);
    const ground = new THREE.Mesh(groundGeo, new THREE.MeshBasicMaterial({ color: '#150806' }));
    ground.position.y = -0.6;
    ground.name = 'caldera-floor';
    const glow = [];

    // The volcano: a cone on the horizon with a glowing crater and lava rivers.
    const va = -1.0;
    const vr = 560;
    const vx = Math.cos(va) * vr;
    const vz = Math.sin(va) * vr;
    const profile = [[330, -1], [262, 40], [176, 118], [104, 200], [70, 250], [58, 266], [46, 258], [30, 240]];
    const cone = new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), 56);
    const cp = cone.attributes.position;
    const coneCol = [];
    for (let i = 0; i < cp.count; i++) {
      const x = cp.getX(i);
      const y = cp.getY(i);
      const z = cp.getZ(i);
      const h = vertexHash(x, y, z, 3);
      const k = 1 + (h - 0.5) * 0.14 * Math.min(1, y / 60 + 0.2);
      cp.setX(i, x * k);
      cp.setZ(i, z * k);
      const c = new THREE.Color('#2a120c').lerp(new THREE.Color('#5a2414'), Math.max(0, (y - 200) / 70));
      if (y > 250) c.lerp(new THREE.Color('#ff7a2a'), 0.6); // crater rim lit from inside
      c.multiplyScalar(0.8 + h * 0.4);
      coneCol.push(c.r, c.g, c.b);
    }
    cone.setAttribute('color', new THREE.Float32BufferAttribute(coneCol, 3));
    cone.translate(vx, 0, vz);
    const coneMesh = new THREE.Mesh(cone, new THREE.MeshBasicMaterial({ vertexColors: true, fog: false }));
    coneMesh.renderOrder = -6;
    coneMesh.name = 'volcano';
    // Crater glow and lava rivers
    const craterTop = new THREE.CircleGeometry(44, 24);
    craterTop.rotateX(-Math.PI / 2);
    glow.push(colorize(bake(craterTop, transform(vx, 246, vz)), '#ff8a2a', 3));
    const radiusAt = (y) => {
      for (let k = 0; k < profile.length - 1; k++) {
        const [r0, y0] = profile[k];
        const [r1, y1] = profile[k + 1];
        if (y >= y0 && y <= y1) return r0 + ((y - y0) / (y1 - y0)) * (r1 - r0);
      }
      return profile[0][0];
    };
    for (let rv = 0; rv < 5; rv++) {
      // Rivers run down the side that faces the arena.
      let a = va + Math.PI + (rand() - 0.5) * 1.6;
      let prev = null;
      for (let y = 262; y > 20; y -= 18) {
        a += (rand() - 0.5) * 0.08;
        const r = radiusAt(y) + 2;
        const p = [vx + Math.cos(a) * r, y, vz + Math.sin(a) * r];
        if (prev) glow.push(colorize(bar(prev, p, 5 + (262 - y) / 30), y > 180 ? '#ff8a2a' : V.lava, y > 180 ? 2.6 : 1.8));
        prev = p;
      }
    }
    const backdropGlow = new THREE.Mesh(merge(glow), this.mat.backdropGlow);
    backdropGlow.renderOrder = -4;
    const craterLight = new THREE.Sprite(new THREE.SpriteMaterial({
      map: glowTexture(), color: new THREE.Color('#ff6a1a').multiplyScalar(1.4), transparent: true, blending: THREE.AdditiveBlending,
      depthWrite: false, fog: false,
    }));
    craterLight.position.set(vx, 285, vz);
    craterLight.scale.setScalar(260);

    // The geothermal plant: chimneys round the stadium, beacons on top.
    const stacks = [];
    const bands = [];
    const steam = [];
    for (let k = 0; k < 8; k++) {
      const a = Math.PI / 8 + (k * Math.PI) / 4 + (rand() - 0.5) * 0.12;
      const d = 122 + rand() * 18;
      const x = Math.cos(a) * d;
      const z = Math.sin(a) * d;
      const h = 34 + rand() * 14;
      const r = 3 + rand() * 1.2;
      const shaft = new THREE.CylinderGeometry(r * 0.7, r, h, 10, 1, true);
      stacks.push(colorize(bake(shaft, transform(x, h / 2 - 0.5, z)), '#3a3432'));
      stacks.push(colorize(bake(new THREE.BoxGeometry(14, 9, 11), transform(x + Math.cos(a) * 6, 4, z + Math.sin(a) * 6, -a)), '#2a2523'));
      for (const y of [h * 0.55, h * 0.8]) {
        const band = new THREE.CylinderGeometry(r * (1 - (0.3 * y) / h) + 0.08, r * (1 - (0.3 * y) / h) + 0.08, 0.6, 10, 1, true);
        bands.push(colorize(bake(band, transform(x, y, z)), V.orange, 2.2));
      }
      bands.push(colorize(bake(new THREE.BoxGeometry(1.2, 1.2, 1.2), transform(x, h + 0.2, z)), '#ff3355', 3));
      for (let p = 0; p < 6; p++) {
        steam.push({
          pos: [x, h, z], size: 16 + rand() * 10, speed: 0.04 + rand() * 0.02, rise: 50 + rand() * 20, phase: (p + rand() * 0.5) / 6,
          color: '#8c807a',
        });
      }
    }
    const stackGeo = merge(stacks);
    stackGeo.computeVertexNormals();
    const stackMesh = new THREE.Mesh(stackGeo, new THREE.MeshLambertMaterial({ vertexColors: true }));
    const bandMesh = new THREE.Mesh(merge(bands), this.mat.neon);

    // Smoke from the volcano and steam from the chimneys
    const smoke = [];
    for (let p = 0; p < 26; p++) {
      smoke.push({
        pos: [vx + (rand() - 0.5) * 40, 262, vz + (rand() - 0.5) * 40], size: 80 + rand() * 70, speed: 0.012 + rand() * 0.008,
        rise: 320 + rand() * 120, phase: p / 26 + rand() * 0.02, color: rand() < 0.5 ? '#2c201c' : '#3a2a24',
      });
    }
    const plume = createPuffs(smoke, { glow: '#c2461a', opacity: 0.9, wind: [0.8, 0.35] });
    plume.name = 'volcano-plume';
    const steamPuffs = createPuffs(steam, { glow: '#b8aaa2', opacity: 0.2, wind: [0.5, 0.2] });
    steamPuffs.name = 'steam';
    this.plumes = new THREE.Group();
    this.plumes.add(plume, steamPuffs);
    this.puffMats = [plume.material, steamPuffs.material];

    this.embers = createEmbers(520, rand);
    this.group.add(ground, caldera, coneMesh, backdropGlow, craterLight, stackMesh, bandMesh, this.plumes, this.embers);
  }

  updateTiles(sim) {
    const { m, q, e, p, c } = this.tileTmp;
    const crumblers = sim?.arenaPhysics?.crumblers;
    const crumblerDefs = this.arena.crumblers;
    const t = this.time;
    for (const v of this.tiles) {
      const live = crumblers?.[v.crumbler]?.tiles[v.tile];
      const def = crumblerDefs[v.crumbler];
      const state = live?.state ?? 'intact';
      const timer = live?.timer ?? 0;
      p.copy(v.home);
      if (live) p.y = live.pos.y;
      e.set(0, 0, 0);
      let glow = 0.18;
      let scale = v.scale;
      if (state === 'cracking') {
        const k = Math.min(1, timer / def.crack);
        const amp = 0.025 + 0.06 * k;
        p.x += Math.sin(t * 61 + v.seed) * amp;
        p.z += Math.cos(t * 53 + v.seed) * amp;
        p.y += Math.sin(t * 47 + v.seed) * amp * 0.5;
        glow = 0.5 + 2.6 * k * (0.75 + 0.25 * Math.sin(t * 34 + v.seed));
      } else if (state === 'falling') {
        const k = Math.min(1, timer / def.fall);
        e.set(v.tilt[0] * k, 0, v.tilt[1] * k);
        glow = 3;
      } else if (state === 'gone') {
        scale = null;
      } else if (state === 'rising') {
        const k = Math.min(1, timer / def.rise);
        glow = 0.18 + 2.2 * (1 - k);
      }
      if (scale) {
        q.setFromEuler(e);
        m.compose(p, q, scale);
      } else {
        m.makeScale(0, 0, 0);
      }
      this.tileMesh.setMatrixAt(v.index, m);
      this.tileMesh.setColorAt(v.index, c.setScalar(glow));
    }
    this.tileMesh.instanceMatrix.needsUpdate = true;
    this.tileMesh.instanceColor.needsUpdate = true;
  }

  update(dt, simTime, sim, player) {
    this.time += dt;
    const t = this.time;
    this.lavaMat.uniforms.uTime.value = t;
    this.mat.forceField.map.offset.x += dt * 0.02;
    this.mat.forceField.map.offset.y += dt * 0.05;
    this.updateCommon(dt, simTime, player);

    // Lift lights: green while up, amber flashing before it sinks, red while it is down.
    for (const mv of this.movers) {
      const s = liftState(mv.def, simTime);
      let color = V.green;
      let k = 2;
      if (s.state === 'up' && s.left < 2.2) {
        color = V.yellow;
        k = Math.sin(t * 16) > 0 ? 3 : 0.6;
      } else if (s.state === 'sinking' || s.state === 'down') {
        color = V.red;
        k = 2.4 + Math.sin(t * 6) * 0.6;
      } else if (s.state === 'rising') {
        color = V.yellow;
        k = 2;
      }
      mv.lampMat.color.set(color).multiplyScalar(k);
    }

    if (this.tileMesh) this.updateTiles(sim);

    for (const v of this.vents) {
      const s = ventState(v.def, simTime);
      let boost = 0.75 + Math.sin(t * 1.7 + v.def.pos[0]) * 0.08;
      let ring = 0.14;
      let column = 0;
      let height = 0.25;
      if (s.state === 'warn') {
        const k = s.into / v.def.warn;
        boost = 0.9 + 1.8 * k + Math.sin(t * (8 + k * 14)) * 0.3 * k;
        ring = Math.sin(t * 14) > 0 ? 0.9 : 0.25;
        column = 0.12 * k;
        height = 0.2 + 0.15 * k;
        v.ringMat.color.set(V.yellow);
      } else if (s.state === 'erupt') {
        boost = 2.8;
        ring = 0.6;
        const rise = Math.min(1, s.into / 0.22);
        const fade = Math.min(1, s.left / 0.5);
        column = rise * fade * 1.1;
        height = 0.4 + 0.6 * rise;
        v.ringMat.color.set(V.red);
      } else {
        v.ringMat.color.set(V.yellow);
      }
      v.mouthMat.uniforms.uBoost.value = boost;
      v.ringMat.opacity = ring;
      v.colMat.uniforms.uIntensity.value = column;
      v.column.visible = column > 0.01;
      v.column.scale.set(1, height, 1);
    }

    if (this.tower) {
      const { core, orbitA, orbitB, heartY } = this.tower;
      core.rotation.y += dt * 0.6;
      core.rotation.x += dt * 0.25;
      core.position.y = heartY + Math.sin(t * 1.2) * 0.5;
      core.material.emissiveIntensity = 2.6 + Math.sin(t * 2.3) * 0.5;
      orbitA.rotation.x = t * 0.6;
      orbitA.rotation.y = t * 0.35;
      orbitB.rotation.x = -t * 0.45 + 1;
      orbitB.rotation.z = t * 0.55;
    }

    for (const m of this.puffMats) m.uniforms.uTime.value = t;
    this.embers.material.uniforms.uTime.value = t;

    for (const holder of this.billboards.userData.holders) {
      const s = holder.userData.screen;
      s.material.color.setScalar(1.12 + Math.sin(t * 7 + holder.position.x) * 0.06 + (Math.random() < 0.004 ? -0.8 : 0));
    }
    this.billboards.userData.ticker.map.offset.x += dt * 0.08;
    this.stadium.update(dt, t);
  }
}
