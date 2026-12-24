import * as THREE from 'three';
import { math } from '@nitro/shared';
import { bake, bar, colorize, merge, transform } from '../rendering/geometry.js';
import { bannerTexture, conduitTexture } from '../rendering/textures.js';

// The stadium around the arena: grandstands with a robot crowd, posts and holo banners
// on the walls, energy conduits along the walls, corner towers with searchlights, and
// drones overhead. None of it has colliders: it sits outside the walls, inside the wall
// volume above the drivable height, or high in the air.
//
// Budget: everything animated runs on the GPU or touches a handful of objects, so the
// whole stadium costs about a dozen draw calls and almost no CPU.

const NEON = { cyan: '#19e3ff', magenta: '#ff2bd6', orange: '#ff7a1a', lime: '#b6ff3b', yellow: '#ffc21a' };
const CROWD_COLORS = ['#19e3ff', '#19e3ff', '#ff2bd6', '#ff7a1a', '#b6ff3b', '#ffc21a', '#8a7bff', '#ffffff'];
const BANNER_COLORS = [NEON.cyan, NEON.magenta, NEON.orange, NEON.lime];

// The four straight sides. yaw turns local +z (outwards) to the side's outward
// direction; local +x runs along the side.
const SIDES = [
  { id: 'north', yaw: Math.PI },
  { id: 'south', yaw: 0 },
  { id: 'west', yaw: -Math.PI / 2 },
  { id: 'east', yaw: Math.PI / 2 },
];

const ROWS = 6;
const ROW_DEPTH = 1.5;
const ROW_RISE = 0.85;
const FIRST_ROW_TOP = 4.3; // just above the 4 m outer wall
const STAND_EXTENT = 70;
const SEAT_SPACING = 1.25;
const SEAT_FILL = 0.6;
const TOWER_OFFSET = 93;
const LAMP_HEIGHT = 25.2;

const UP = new THREE.Vector3(0, 1, 0);

/** Where along a side the billboard poles stand: the stands leave a gap there. */
function gapsFor(side, poles) {
  const out = new THREE.Vector3(Math.sin(side.yaw), 0, Math.cos(side.yaw));
  const along = new THREE.Vector3(Math.cos(side.yaw), 0, -Math.sin(side.yaw));
  return poles
    .filter((p) => (p.x * out.x + p.z * out.z) / Math.hypot(p.x, p.z) > 0.9)
    .map((p) => p.x * along.x + p.z * along.z);
}

/** Splits [-extent, extent] around the gaps (each 4.4 m wide). */
function segmentsFor(gaps, extent) {
  const cuts = [...gaps].sort((a, b) => a - b);
  const out = [];
  let start = -extent;
  for (const g of cuts) {
    if (g - 2.2 > start + 4) out.push([start, g - 2.2]);
    start = g + 2.2;
  }
  if (extent > start + 4) out.push([start, extent]);
  return out;
}

// ------------------------------------------------------------------ crowd

const BOX_FACES = ['px', 'nx', 'py', 'ny', 'pz', 'nz'];

/** Keeps only the listed faces of a BoxGeometry (px, nx, py, ny, pz, nz). */
function keepFaces(box, keep) {
  const index = box.index.array;
  const out = [];
  BOX_FACES.forEach((face, i) => {
    if (keep.includes(face)) for (let k = 0; k < 6; k++) out.push(index[i * 6 + k]);
  });
  box.setIndex(out);
  box.clearGroups();
  return box;
}

/**
 * One robot fan, standing at the origin and facing -z. Parts carry aArm and aGlow.
 * Faces nobody in the arena can see (backs, the body's caps) are left out: with well
 * over a thousand fans, that keeps the crowd to about 40 triangles each.
 */
function robotGeometry() {
  const parts = [];
  const part = (geo, color, { arm = 0, glow = 0 } = {}) => {
    geo.deleteAttribute('uv');
    const n = geo.attributes.position.count;
    const c = new THREE.Color(color);
    geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 3).map((_, i) => [c.r, c.g, c.b][i % 3]), 3));
    geo.setAttribute('aArm', new THREE.BufferAttribute(new Float32Array(n).fill(arm), 1));
    geo.setAttribute('aGlow', new THREE.BufferAttribute(new Float32Array(n).fill(glow), 1));
    parts.push(geo);
  };
  const body = new THREE.CylinderGeometry(0.24, 0.3, 0.74, 4, 1, true);
  body.rotateY(Math.PI / 4);
  body.translate(0, 0.37, 0);
  part(body, '#5a6390');
  const head = keepFaces(new THREE.BoxGeometry(0.4, 0.32, 0.36), ['px', 'nx', 'py', 'ny', 'nz']);
  head.translate(0, 0.98, 0);
  part(head, '#6d77a8');
  // The visor is a single quad on the face: a plane faces +z, so turn it round.
  const visor = new THREE.PlaneGeometry(0.32, 0.09);
  visor.rotateY(Math.PI);
  visor.translate(0, 1.0, -0.19);
  part(visor, '#ffffff', { glow: 1 });
  for (const s of [-1, 1]) {
    const arm = keepFaces(new THREE.BoxGeometry(0.11, 0.46, 0.11), ['px', 'nx', 'py', 'ny', 'nz']);
    arm.translate(s * 0.33, 0.62 - 0.23, 0);
    part(arm, '#4f5884', { arm: s });
  }
  const merged = merge(parts);
  return merged;
}

/**
 * The crowd: one instanced mesh. Bobbing, arm waving, the stadium wave and the
 * excitement after big moments all run in the vertex shader from three uniforms.
 */
function createCrowd(spots, uniforms) {
  const geo = robotGeometry();
  const count = spots.length;
  const phase = new Float32Array(count * 2);
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
attribute float aArm;
attribute float aGlow;
attribute vec2 aPhase;
uniform float uTime;
uniform float uExcite;
uniform float uWave;
varying float vGlow;`)
      .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
float crowdPh = aPhase.x;
// A wave runs round the stands; excitement lifts everyone at once.
float crowdWave = uWave * smoothstep(0.75, 1.0, sin(aPhase.y * 2.0 - uTime * 1.8));
float crowdCheer = clamp(uExcite * (0.7 + 0.3 * crowdPh) + crowdWave, 0.0, 1.0);
float idleWave = 0.9 * smoothstep(0.82, 1.0, sin(uTime * 0.8 + crowdPh * 61.0));
float armAng = aArm * (0.12 + idleWave + crowdCheer * (1.9 + 0.6 * sin(uTime * 9.0 + crowdPh * 21.0)));
mat2 armRot = mat2(cos(armAng), sin(armAng), -sin(armAng), cos(armAng));
if (aArm != 0.0) objectNormal.xy = armRot * objectNormal.xy;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
if (aArm != 0.0) {
  vec2 pivot = vec2(aArm * 0.33, 0.62);
  transformed.xy = armRot * (transformed.xy - pivot) + pivot;
}
transformed.y += abs(sin(uTime * (3.5 + crowdPh * 3.0) + crowdPh * 37.0)) * (0.025 + crowdCheer * 0.32);
vGlow = aGlow;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
varying float vGlow;`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
// The stands are lit by the stadium itself: a little self-light keeps the fans
// readable against the night, and visors glow.
totalEmissiveRadiance += vColor.rgb * (0.3 + vGlow * 2.4);`);
  };
  mat.customProgramCacheKey = () => 'stadium-crowd';

  const mesh = new THREE.InstancedMesh(geo, mat, count);
  mesh.name = 'crowd';
  mesh.frustumCulled = false;
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const p = new THREE.Vector3();
  const s = new THREE.Vector3();
  const c = new THREE.Color();
  spots.forEach((spot, i) => {
    p.set(spot.x, spot.y, spot.z);
    q.setFromAxisAngle(UP, spot.yaw);
    s.setScalar(spot.scale);
    mesh.setMatrixAt(i, m.compose(p, q, s));
    mesh.setColorAt(i, c.set(spot.color));
    phase[i * 2] = spot.phase;
    phase[i * 2 + 1] = Math.atan2(spot.z, spot.x);
  });
  geo.setAttribute('aPhase', new THREE.InstancedBufferAttribute(phase, 2));
  return mesh;
}

// ------------------------------------------------------------------ stands

function buildStands(halfSize, poles, rand) {
  const solid = [];
  const neon = [];
  const seats = [];
  const front = halfSize + 2.4;
  const back = front + ROWS * ROW_DEPTH;
  const topRow = FIRST_ROW_TOP + (ROWS - 1) * ROW_RISE;

  for (const side of SIDES) {
    const rot = transform(0, 0, 0, side.yaw);
    for (const [x0, x1] of segmentsFor(gapsFor(side, poles), STAND_EXTENT)) {
      const len = x1 - x0;
      const cx = (x0 + x1) / 2;
      for (let r = 0; r < ROWS; r++) {
        const top = FIRST_ROW_TOP + r * ROW_RISE;
        const z = front + (r + 0.5) * ROW_DEPTH;
        const row = new THREE.BoxGeometry(len, top + 0.5, ROW_DEPTH);
        row.translate(cx, (top - 0.5) / 2, z);
        solid.push(colorize(bake(row, rot), r % 2 ? '#1a2352' : '#141c45'));
        // Seat-row lights along each step edge
        const edgeZ = z - ROW_DEPTH / 2 - 0.02;
        if (r % 2 === 0) neon.push(colorize(bake(bar([x0, top + 0.02, edgeZ], [x1, top + 0.02, edgeZ], 0.07), rot), NEON.cyan, 1.1));
        // Fans on this row
        for (let x = x0 + 0.8; x < x1 - 0.6; x += SEAT_SPACING) {
          if (rand() > SEAT_FILL) continue;
          const lx = x + (rand() - 0.5) * 0.35;
          const lz = z + (rand() - 0.5) * 0.3;
          const world = new THREE.Vector3(lx, top, lz).applyMatrix4(rot);
          seats.push({
            x: world.x, y: world.y, z: world.z,
            yaw: side.yaw + (rand() - 0.5) * 0.5,
            scale: 0.92 + rand() * 0.18,
            color: CROWD_COLORS[Math.floor(rand() * CROWD_COLORS.length)],
            phase: rand(),
          });
        }
      }
      // Back wall with a neon crown
      const wallTop = topRow + 2.6;
      const wall = new THREE.BoxGeometry(len, wallTop + 0.5, 0.8);
      wall.translate(cx, (wallTop - 0.5) / 2, back + 0.4);
      solid.push(colorize(bake(wall, rot), '#0f1636'));
      neon.push(colorize(bake(bar([x0, wallTop, back], [x1, wallTop, back], 0.18), rot), NEON.magenta, 2.2));
      neon.push(colorize(bake(bar([x0, topRow + 1.2, back - 0.02], [x1, topRow + 1.2, back - 0.02], 0.08), rot), NEON.cyan, 1.4));
      // End caps: stair towers at both ends of each segment
      for (const ex of [x0 - 0.4, x1 + 0.4]) {
        const cap = new THREE.BoxGeometry(0.8, wallTop + 1, back - front + 0.8);
        cap.translate(ex, (wallTop + 1 - 1) / 2, (front + back + 0.8) / 2);
        solid.push(colorize(bake(cap, rot), '#1b2554'));
        neon.push(colorize(bake(bar([ex, wallTop + 0.52, front], [ex, wallTop + 0.52, back + 0.8], 0.12), rot), NEON.orange, 2.4));
        neon.push(colorize(bake(bar([ex, -0.5, front - 0.02], [ex, wallTop + 0.5, front - 0.02], 0.1), rot), NEON.cyan, 1.8));
      }
    }
  }
  return { solid, neon, seats };
}

/** Lattice towers in the four corners, each carrying a searchlight. */
function buildTowers() {
  const solid = [];
  const neon = [];
  const lamps = [];
  [[1, 1], [1, -1], [-1, 1], [-1, -1]].forEach(([sx, sz], i) => {
    const x = sx * TOWER_OFFSET;
    const z = sz * TOWER_OFFSET;
    const shaft = new THREE.CylinderGeometry(1.1, 2.6, 24, 4);
    shaft.rotateY(Math.PI / 4);
    solid.push(colorize(bake(shaft, transform(x, 11.5, z)), '#141b40'));
    // Neon on the four corner edges, in the colour of the tower's beam, so the towers
    // read against the dark skyline.
    const edge = i % 2 ? NEON.magenta : NEON.cyan;
    for (const [cx, cz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
      const bottom = [x + cx * 2.6 * Math.SQRT1_2, -0.5, z + cz * 2.6 * Math.SQRT1_2];
      const top = [x + cx * 1.1 * Math.SQRT1_2, 23.4, z + cz * 1.1 * Math.SQRT1_2];
      neon.push(colorize(bar(bottom, top, 0.16), edge, 2.2));
    }
    for (const [y, color] of [[6, NEON.magenta], [12, NEON.cyan], [18, NEON.magenta]]) {
      const r = math.lerp(2.6, 1.1, (y + 0.5) / 24) * Math.SQRT1_2 * 2 + 0.12;
      const band = new THREE.BoxGeometry(r, 0.16, r);
      neon.push(colorize(bake(band, transform(x, y, z)), color, 2.4));
    }
    const deck = new THREE.BoxGeometry(4.6, 0.5, 4.6);
    solid.push(colorize(bake(deck, transform(x, 23.6, z, Math.PI / 4)), '#1b2554'));
    const rail = new THREE.BoxGeometry(4.7, 0.12, 4.7);
    neon.push(colorize(bake(rail, transform(x, 23.92, z, Math.PI / 4)), NEON.orange, 2.6));
    const head = new THREE.CylinderGeometry(0.9, 1.1, 1.4, 8);
    solid.push(colorize(bake(head, transform(x, LAMP_HEIGHT, z)), '#262f5c'));
    const lens = new THREE.CylinderGeometry(0.75, 0.75, 0.12, 8);
    neon.push(colorize(bake(lens, transform(x, LAMP_HEIGHT + 0.75, z)), '#e8fbff', 3.2));
    lamps.push(new THREE.Vector3(x, LAMP_HEIGHT + 0.8, z));
  });
  return { solid, neon, lamps };
}

/** Posts on top of the outer walls, every 12 m, with neon caps. Returns banner spots too. */
function buildPosts(halfSize) {
  const solid = [];
  const neon = [];
  const banners = [];
  const line = halfSize + 0.75;
  for (const side of SIDES) {
    const rot = transform(0, 0, 0, side.yaw);
    for (let x = -66; x <= 66; x += 12) {
      const post = new THREE.BoxGeometry(0.8, 5, 0.8);
      post.translate(x, 6.1, line);
      solid.push(colorize(bake(post, rot), '#1d2652'));
      const cap = new THREE.BoxGeometry(1.0, 0.22, 1.0);
      cap.translate(x, 8.72, line);
      neon.push(colorize(bake(cap, rot), NEON.cyan, 2.6));
      const band = new THREE.BoxGeometry(0.86, 0.1, 0.86);
      band.translate(x, 6.2, line);
      neon.push(colorize(bake(band, rot), NEON.magenta, 2));
      // Banner hanging on the arena side of the post
      const at = new THREE.Vector3(x, 6.6, line - 0.62).applyMatrix4(rot);
      banners.push({ pos: at, yaw: side.yaw + Math.PI });
    }
  }
  return { solid, neon, banners };
}

function createBanners(spots, uniforms) {
  const geo = new THREE.PlaneGeometry(1.5, 3.4, 1, 6);
  const mat = new THREE.MeshBasicMaterial({
    map: bannerTexture(), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
  });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = uniforms.uTime;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
float hang = 1.0 - uv.y;
float seed = instanceMatrix[3].x * 0.37 + instanceMatrix[3].z * 0.23;
transformed.z += sin(uTime * 2.4 + hang * 3.2 + seed) * 0.24 * hang;
transformed.x += sin(uTime * 1.6 + seed * 1.7) * 0.07 * hang;`);
  };
  mat.customProgramCacheKey = () => 'stadium-banner';
  const mesh = new THREE.InstancedMesh(geo, mat, spots.length);
  mesh.name = 'banners';
  mesh.frustumCulled = false;
  mesh.renderOrder = 4;
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const one = new THREE.Vector3(1, 1, 1);
  const c = new THREE.Color();
  spots.forEach((s, i) => {
    q.setFromAxisAngle(UP, s.yaw);
    mesh.setMatrixAt(i, m.compose(s.pos, q, one));
    mesh.setColorAt(i, c.set(BANNER_COLORS[i % BANNER_COLORS.length]).multiplyScalar(1.4));
  });
  return mesh;
}

/** A strip of flowing chevrons along the inner face of every outer wall. */
function createConduits(arena) {
  const parts = [];
  for (const piece of arena.staticPieces) {
    if (piece.style !== 'outerWall') continue;
    const [x, , z] = piece.pos;
    const [w, , l] = piece.size;
    const alongX = w >= l;
    const length = alongX ? w : l;
    const thickness = alongX ? l : w;
    const g = new THREE.PlaneGeometry(length, 0.42);
    const uv = g.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * (length / 8));
    const across = alongX ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(1, 0, 0);
    across.applyAxisAngle(UP, piece.yaw || 0);
    if (across.x * -x + across.z * -z < 0) across.negate();
    const m = new THREE.Matrix4().lookAt(new THREE.Vector3(), across.clone().negate(), UP);
    m.setPosition(x + across.x * (thickness / 2 + 0.04), 2.25, z + across.z * (thickness / 2 + 0.04));
    parts.push(bake(g, m));
  }
  const mat = new THREE.MeshBasicMaterial({
    map: conduitTexture(), color: new THREE.Color(1.5, 1.5, 1.5), transparent: true, blending: THREE.AdditiveBlending,
    depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  });
  const mesh = new THREE.Mesh(merge(parts), mat);
  mesh.name = 'conduits';
  mesh.renderOrder = 3;
  return mesh;
}

// ------------------------------------------------------------------ sky

/**
 * A soft light beam: brightest at uv.y = 0 (the lamp), fading along its length and
 * towards its silhouette. Works on an InstancedMesh too, tinted by the instance colour.
 */
function beamMaterial(color, opacity = 0.16) {
  return new THREE.ShaderMaterial({
    uniforms: { color: { value: new THREE.Color(color) }, opacity: { value: opacity } },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      uniform vec3 color;
      varying vec2 vUv;
      varying vec3 vNormal;
      varying vec3 vView;
      varying vec3 vColor;
      void main() {
        vUv = uv;
        vec4 local = vec4(position, 1.0);
        vec3 n = normal;
        vColor = color;
        #ifdef USE_INSTANCING
          local = instanceMatrix * local;
          n = mat3(instanceMatrix) * n;
        #endif
        #ifdef USE_INSTANCING_COLOR
          vColor *= instanceColor;
        #endif
        vec4 mv = modelViewMatrix * local;
        vNormal = normalize(normalMatrix * n);
        vView = normalize(-mv.xyz);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform float opacity;
      varying vec2 vUv;
      varying vec3 vNormal;
      varying vec3 vView;
      varying vec3 vColor;
      void main() {
        float facing = abs(dot(normalize(vNormal), normalize(vView)));
        float fade = pow(1.0 - vUv.y, 1.7);
        gl_FragColor = vec4(vColor, opacity * fade * facing * facing);
        #include <colorspace_fragment>
      }`,
  });
}

function createSearchlights(lamps) {
  const length = 230;
  const geo = new THREE.CylinderGeometry(15, 0.7, length, 18, 1, true);
  geo.translate(0, length / 2, 0);
  const mats = [beamMaterial(NEON.cyan), beamMaterial(NEON.magenta)];
  const group = new THREE.Group();
  group.name = 'searchlights';
  const beams = lamps.map((lamp, i) => {
    const mesh = new THREE.Mesh(geo, mats[i % 2]);
    mesh.position.copy(lamp);
    mesh.frustumCulled = false;
    mesh.renderOrder = 6;
    group.add(mesh);
    return { mesh, home: Math.atan2(-lamp.x, -lamp.z), seed: i * 1.93 };
  });
  return { group, beams };
}

function droneGeometries() {
  const body = [];
  const glow = [];
  const hull = new THREE.OctahedronGeometry(1, 0);
  hull.scale(1.1, 0.42, 1.5);
  body.push(colorize(bake(hull), '#2a3566'));
  for (const [x, z] of [[1.15, 1.15], [-1.15, 1.15], [1.15, -1.15], [-1.15, -1.15]]) {
    body.push(colorize(bar([0, 0, 0], [x, 0.05, z], 0.14), '#1d244c'));
    body.push(colorize(bake(new THREE.CylinderGeometry(0.42, 0.42, 0.12, 8), transform(x, 0.06, z)), '#1a2147'));
    const ring = new THREE.TorusGeometry(0.55, 0.09, 3, 12);
    ring.rotateX(Math.PI / 2);
    glow.push(colorize(bake(ring, transform(x, 0.12, z)), '#ffffff', 1.2));
  }
  glow.push(colorize(bake(new THREE.IcosahedronGeometry(0.4, 0), transform(0, -0.42, 0)), '#ffffff', 1.5));
  glow.push(colorize(bake(new THREE.BoxGeometry(0.6, 0.08, 0.1), transform(0, 0.05, -1.45)), '#ffffff', 1.2));
  const b = merge(body);
  b.computeVertexNormals();
  return { body: b, glow: merge(glow) };
}

const DRONE_PATHS = [
  { r: 62, rz: 48, h: 24, w: 0.07, ph: 0 },
  { r: 40, rz: 58, h: 28, w: -0.09, ph: 1.7 },
  { r: 70, rz: 70, h: 31, w: 0.05, ph: 3.1 },
  { r: 28, rz: 34, h: 21, w: -0.12, ph: 4.4 },
  { r: 55, rz: 30, h: 26, w: 0.1, ph: 5.2 },
  { r: 74, rz: 52, h: 34, w: -0.06, ph: 2.4 },
];
const DRONE_LIGHTS = [NEON.cyan, NEON.magenta, NEON.orange, NEON.lime, NEON.cyan, NEON.yellow];

function createDrones() {
  const { body, glow } = droneGeometries();
  const n = DRONE_PATHS.length;
  const bodies = new THREE.InstancedMesh(body, new THREE.MeshLambertMaterial({ vertexColors: true }), n);
  const lights = new THREE.InstancedMesh(glow, new THREE.MeshBasicMaterial({ vertexColors: true }), n);
  for (const m of [bodies, lights]) {
    m.frustumCulled = false;
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  }
  bodies.name = 'drones';
  lights.name = 'drone-lights';
  // A faint scanning beam under each drone, so they read from the track. The cone is
  // one unit long, narrow end (uv.y = 0) at the drone; each instance stretches it to
  // the floor.
  const cone = new THREE.CylinderGeometry(3.4, 0.3, 1, 14, 1, true);
  cone.translate(0, 0.5, 0);
  cone.rotateX(Math.PI);
  const beams = new THREE.InstancedMesh(cone, beamMaterial('#ffffff', 0.2), n);
  beams.name = 'drone-beams';
  beams.frustumCulled = false;
  beams.renderOrder = 6;
  beams.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  const c = new THREE.Color();
  for (let i = 0; i < n; i++) {
    lights.setColorAt(i, c.set(DRONE_LIGHTS[i]));
    beams.setColorAt(i, c.set(DRONE_LIGHTS[i]).lerp(new THREE.Color('#ffffff'), 0.35));
  }
  const group = new THREE.Group();
  group.add(bodies, lights, beams);
  return { group, bodies, lights, beams };
}

// ------------------------------------------------------------------ stadium

export class Stadium {
  constructor(arena, poles) {
    const rand = math.seededRandom(404);
    this.group = new THREE.Group();
    this.group.name = 'stadium';
    this.uniforms = { uTime: { value: 0 }, uExcite: { value: 0 }, uWave: { value: 0 } };
    this.excite = 0;
    this.wave = 0;
    this.waveTarget = 0;

    const stands = buildStands(arena.halfSize, poles, rand);
    const towers = buildTowers();
    const posts = buildPosts(arena.halfSize);
    const solid = merge([...stands.solid, ...towers.solid, ...posts.solid]);
    solid.computeVertexNormals();
    const structure = new THREE.Mesh(solid, new THREE.MeshLambertMaterial({ vertexColors: true }));
    structure.name = 'stands';
    const neon = new THREE.Mesh(merge([...stands.neon, ...towers.neon, ...posts.neon]), new THREE.MeshBasicMaterial({ vertexColors: true }));
    neon.name = 'stands-neon';

    // Shuffle the fans so that a lower quality setting can draw a random subset.
    const seats = stands.seats;
    for (let i = seats.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [seats[i], seats[j]] = [seats[j], seats[i]];
    }
    this.crowd = createCrowd(seats, this.uniforms);
    this.fans = seats.length;
    this.banners = createBanners(posts.banners, this.uniforms);
    this.conduits = createConduits(arena);
    this.searchlights = createSearchlights(towers.lamps);
    this.drones = createDrones();

    this.group.add(structure, neon, this.crowd, this.banners, this.conduits, this.searchlights.group, this.drones.group);
    this.tmp = { m: new THREE.Matrix4(), q: new THREE.Quaternion(), e: new THREE.Euler(0, 0, 0, 'YXZ'), p: new THREE.Vector3(), s: new THREE.Vector3(1, 1, 1), d: new THREE.Vector3(), c: new THREE.Color() };
  }

  /** Fewer fans on lower settings, and no light beams on low. */
  setPreset(preset) {
    const density = preset.id === 'low' ? 0.4 : preset.id === 'medium' ? 0.7 : 1;
    this.crowd.count = Math.round(this.fans * density);
    this.searchlights.group.visible = preset.id !== 'low';
    this.drones.beams.visible = preset.id !== 'low';
  }

  /** The crowd jumps up: 1 for a takedown, less for smaller moments. */
  cheer(amount) {
    this.excite = Math.max(this.excite, Math.min(1, amount));
  }

  /** A stadium wave runs round the stands while this is on (countdown, results, title). */
  setWave(on) {
    this.waveTarget = on ? 1 : 0;
  }

  update(dt, time) {
    const u = this.uniforms;
    u.uTime.value = time;
    this.excite = Math.max(0, this.excite - dt * 0.33);
    u.uExcite.value = math.damp(u.uExcite.value, this.excite, 6, dt);
    this.wave = math.damp(this.wave, this.waveTarget, 1.2, dt);
    u.uWave.value = this.wave;
    this.conduits.material.map.offset.x -= dt * 0.55;

    const { m, q, e, p, s, d, c } = this.tmp;
    for (const b of this.searchlights.beams) {
      const yaw = b.home + Math.sin(time * 0.21 + b.seed) * 0.8;
      const tilt = 0.42 + 0.32 * (0.5 + 0.5 * Math.sin(time * 0.33 + b.seed * 1.3));
      d.set(Math.sin(tilt) * Math.sin(yaw), Math.cos(tilt), Math.sin(tilt) * Math.cos(yaw));
      b.mesh.quaternion.setFromUnitVectors(UP, d);
    }

    const { bodies, lights, beams } = this.drones;
    DRONE_PATHS.forEach((path, i) => {
      const a = path.ph + time * path.w;
      p.set(Math.cos(a) * path.r, path.h + Math.sin(time * 0.6 + path.ph) * 1.2, Math.sin(a) * path.rz);
      // Heading along the path, banked into the turn.
      const vx = -Math.sin(a) * path.r * path.w;
      const vz = Math.cos(a) * path.rz * path.w;
      e.set(0.12, Math.atan2(-vx, -vz), -Math.sign(path.w) * 0.22);
      q.setFromEuler(e);
      m.compose(p, q, s);
      bodies.setMatrixAt(i, m);
      lights.setMatrixAt(i, m);
      const blink = (time * 0.9 + i * 0.37) % 1 < 0.08 ? 3 : 1;
      lights.setColorAt(i, c.set(DRONE_LIGHTS[i]).multiplyScalar(1.6 * blink));
      // The beam swings slowly as if scanning the track, and reaches the floor.
      e.set(Math.sin(time * 0.7 + i * 2.1) * 0.28, 0, Math.cos(time * 0.53 + i * 1.3) * 0.28);
      q.setFromEuler(e);
      m.compose(p, q, d.set(1, p.y + 0.5, 1));
      beams.setMatrixAt(i, m);
    });
    bodies.instanceMatrix.needsUpdate = true;
    lights.instanceMatrix.needsUpdate = true;
    lights.instanceColor.needsUpdate = true;
    beams.instanceMatrix.needsUpdate = true;
  }
}
