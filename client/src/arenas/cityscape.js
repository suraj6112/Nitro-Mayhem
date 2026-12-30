import * as THREE from 'three';
import { math } from '@nitro/shared';
import { billboardTexture, facadeTextures, tickerTexture } from '../rendering/textures.js';
import { bake, boxFaces, colorize, merge, transform } from '../rendering/geometry.js';

// Backdrop around the arena: sky dome, stars, skyline, billboards and giant arches.
// None of it has colliders; it all sits outside the walls or high above the track.

export function createSky(theme) {
  const [top, mid, horizon] = theme.sky;
  const geo = new THREE.SphereGeometry(900, 32, 16);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      top: { value: new THREE.Color(top) },
      mid: { value: new THREE.Color(mid) },
      horizon: { value: new THREE.Color(horizon) },
    },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 top; uniform vec3 mid; uniform vec3 horizon;
      varying vec3 vDir;
      void main() {
        float h = vDir.y;
        vec3 c = mix(mid, top, smoothstep(0.05, 0.6, h));
        c = mix(horizon * 0.55, c, smoothstep(-0.02, 0.16, h));
        c += horizon * 0.35 * exp(-abs(h) * 22.0);
        gl_FragColor = vec4(c, 1.0);
        #include <colorspace_fragment>
      }`,
  });
  const sky = new THREE.Mesh(geo, mat);
  sky.renderOrder = -10;
  sky.frustumCulled = false;
  return sky;
}

export function createStars(count = 700) {
  const rand = math.seededRandom(5);
  const pos = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const theta = rand() * Math.PI * 2;
    const y = 0.18 + rand() * 0.82;
    const r = Math.sqrt(1 - y * y);
    pos[i * 3] = Math.cos(theta) * r * 850;
    pos[i * 3 + 1] = y * 850;
    pos[i * 3 + 2] = Math.sin(theta) * r * 850;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const mat = new THREE.PointsMaterial({ color: '#c9d8ff', size: 1.6, sizeAttenuation: false, fog: false, depthWrite: false });
  const stars = new THREE.Points(geo, mat);
  stars.frustumCulled = false;
  return stars;
}

const NEON = ['#19e3ff', '#ff2bd6', '#ff7a1a', '#b6ff3b'];

/** Skyline of towers in rings around the arena, merged into two draw calls. */
export function createSkyline(halfSize) {
  const rand = math.seededRandom(77);
  // The stadium (stands and corner towers) fills the square out to about this.
  const STADIUM_CLEAR = halfSize + 18;
  const surfaces = [];
  const neon = [];
  const rings = [
    { radius: halfSize + 32, count: 34, h: [14, 34], w: [10, 18] },
    { radius: halfSize + 70, count: 44, h: [26, 70], w: [14, 26] },
    { radius: halfSize + 130, count: 52, h: [40, 120], w: [18, 34] },
  ];
  for (const ring of rings) {
    for (let i = 0; i < ring.count; i++) {
      const a = (i / ring.count) * Math.PI * 2 + rand() * 0.08;
      let r = ring.radius + rand() * 18;
      const w = math.lerp(ring.w[0], ring.w[1], rand());
      const l = math.lerp(ring.w[0], ring.w[1], rand());
      // Keep clear of the stadium square (stands and corner towers): towers near the
      // diagonals move outwards.
      const reach = Math.hypot(w, l) / 2;
      r = Math.max(r, (STADIUM_CLEAR + reach) / Math.max(Math.abs(Math.cos(a)), Math.abs(Math.sin(a))));
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      const h = math.lerp(ring.h[0], ring.h[1], rand());
      const yaw = -a + Math.PI / 2;
      const tiers = rand() < 0.45 ? 2 : 1;
      let base = -0.5;
      let tw = w;
      let tl = l;
      let th = tiers === 2 ? h * 0.62 : h;
      for (let t = 0; t < tiers; t++) {
        const m = transform(x, base + th / 2, z, yaw);
        const faces = boxFaces(tw, th, tl, { tile: 16, offset: [i * 7.3, base + th / 2, t * 3.1] });
        surfaces.push(bake(faces.top, m), bake(faces.sides, m));
        // Neon edges on some towers
        if (rand() < 0.55) {
          const color = NEON[Math.floor(rand() * NEON.length)];
          for (const [cx, cz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
            const edge = new THREE.BoxGeometry(0.35, th, 0.35);
            neon.push(colorize(bake(edge, transform(0, 0, 0).multiply(m).multiply(transform((tw / 2) * cx, 0, (tl / 2) * cz))), color, 2.2));
          }
        }
        // Roof beacon
        const beacon = new THREE.BoxGeometry(1.2, 1.2, 1.2);
        if (t === tiers - 1) neon.push(colorize(bake(beacon, transform(0, 0, 0).multiply(m).multiply(transform(0, th / 2 + 1.5, 0))), rand() < 0.5 ? '#ff3355' : '#19e3ff', 3));
        base += th;
        tw *= 0.68;
        tl *= 0.68;
        th = h - th;
      }
    }
  }
  const { map, emissive } = facadeTextures();
  const surfaceMesh = new THREE.Mesh(
    merge(surfaces),
    new THREE.MeshStandardMaterial({ map, emissiveMap: emissive, emissive: '#ffffff', emissiveIntensity: 1.2, roughness: 0.6, metalness: 0.3 }),
  );
  const neonMesh = new THREE.Mesh(merge(neon), new THREE.MeshBasicMaterial({ vertexColors: true }));
  const group = new THREE.Group();
  group.add(surfaceMesh, neonMesh);
  group.name = 'skyline';
  return group;
}

/**
 * Holographic billboards on pylons just outside the walls, high enough to clear the
 * grandstands, each with a scrolling ticker under it.
 * userData: holders (one per billboard), spots (their positions) and ticker (the
 * ticker material, to scroll).
 */
export function createBillboards(halfSize, set = 'neon', poleColor = '#141a33') {
  const group = new THREE.Group();
  const holders = [];
  const tickers = [];
  const spots = [
    { x: 0, z: -(halfSize + 9), yaw: 0 },
    { x: 0, z: halfSize + 9, yaw: Math.PI },
    { x: -(halfSize + 9), z: -26, yaw: Math.PI / 2 },
    { x: halfSize + 9, z: 26, yaw: -Math.PI / 2 },
  ];
  const poleMat = new THREE.MeshStandardMaterial({ color: poleColor, roughness: 0.5, metalness: 0.6 });
  spots.forEach((s, i) => {
    const holder = new THREE.Group();
    holder.position.set(s.x, 0, s.z);
    // The plane's front is +Z; each spot's yaw turns it towards the arena centre.
    holder.rotation.y = s.yaw;
    const screen = new THREE.Mesh(
      new THREE.PlaneGeometry(26, 13),
      new THREE.MeshBasicMaterial({ map: billboardTexture(i, set), color: new THREE.Color(1.2, 1.2, 1.2), side: THREE.DoubleSide }),
    );
    screen.position.y = 20;
    const frame = new THREE.Mesh(new THREE.BoxGeometry(27.4, 14.4, 0.6), poleMat);
    frame.position.set(0, 20, -0.4);
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 0.9, 13, 8), poleMat);
    pole.position.y = 6;
    holder.add(screen, frame, pole);
    holder.userData.screen = screen;
    holder.updateMatrix();
    const ticker = new THREE.PlaneGeometry(26, 1.3);
    const uv = ticker.attributes.uv;
    for (let k = 0; k < uv.count; k++) uv.setX(k, uv.getX(k) * 2);
    tickers.push(bake(ticker, new THREE.Matrix4().makeTranslation(0, 12, 0.05).premultiply(holder.matrix)));
    holders.push(holder);
    group.add(holder);
  });
  const tickerMat = new THREE.MeshBasicMaterial({ map: tickerTexture(set), color: new THREE.Color(1.15, 1.15, 1.15), side: THREE.DoubleSide });
  group.add(new THREE.Mesh(merge(tickers), tickerMat));
  group.name = 'billboards';
  group.userData = { holders, spots, ticker: tickerMat };
  return group;
}

/** Two huge arches spanning the arena: unmistakable landmarks from anywhere on the track. */
export function createArches(halfSize) {
  const r = halfSize * 1.25;
  const cy = -Math.sqrt(r * r - halfSize * halfSize);
  const start = Math.asin(-cy / r);
  const arc = Math.PI - 2 * start;
  const parts = [];
  for (const z of [-halfSize * 0.75, halfSize * 0.75]) {
    for (const [offset, color] of [[0, '#ff2bd6'], [1.6, '#19e3ff']]) {
      const g = new THREE.TorusGeometry(r, 0.45, 6, 96, arc);
      g.rotateZ(start);
      parts.push(colorize(bake(g, transform(0, cy, z + offset)), color, 2.4));
    }
  }
  const mesh = new THREE.Mesh(merge(parts), new THREE.MeshBasicMaterial({ vertexColors: true }));
  mesh.name = 'arches';
  return mesh;
}
