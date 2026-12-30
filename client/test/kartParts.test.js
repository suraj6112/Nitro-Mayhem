import { describe, expect, it } from 'vitest';
import { DEFAULT_VEHICLE_ID, VEHICLES, VEHICLE_LIST, cosmeticsIn } from '@nitro/shared';
import { BODY_BUILDERS, buildChassis } from '../src/vehicles/parts/bodies.js';
import { buildHead, buildTorso } from '../src/vehicles/parts/drivers.js';
import { buildHoverPod, buildKit } from '../src/vehicles/parts/kits.js';
import { mergeKeep } from '../src/vehicles/parts/shapes.js';
import { buildSpoiler } from '../src/vehicles/parts/spoilers.js';
import { buildWheel } from '../src/vehicles/parts/wheels.js';
import { DECAL_PATTERNS, FINISHES } from '../src/vehicles/paintMaterial.js';

const cfg = VEHICLES[DEFAULT_VEHICLE_ID];
const tris = (g) => g.attributes.position.count / 3;
const attrs = (g) => Object.keys(g.attributes).sort().join(',');

function finite(g) {
  const a = g.attributes.position.array;
  for (let i = 0; i < a.length; i++) if (!Number.isFinite(a[i])) return false;
  return true;
}

describe('kart parts', () => {
  it('has a builder for every body in the catalogue', () => {
    for (const item of cosmeticsIn('body')) expect(BODY_BUILDERS[item.id], item.id).toBeTypeOf('function');
  });

  it('builds every body and spoiler into mergeable, finite geometry within the triangle budget', () => {
    const chassis = buildChassis(cfg);
    const torso = buildTorso(cosmeticsIn('driver')[0]);
    const counts = {};
    for (const bodyItem of cosmeticsIn('body')) {
      const body = BODY_BUILDERS[bodyItem.id]();
      expect(body.exhausts).toHaveLength(2);
      for (const key of ['paint', 'trim', 'glow']) {
        expect(attrs(body[key]), `${bodyItem.id} ${key}`).toBe('color,position,surface');
        expect(tris(body[key]), `${bodyItem.id} ${key}`).toBeGreaterThan(0);
        expect(finite(body[key])).toBe(true);
      }
      for (const spoilerItem of cosmeticsIn('spoiler')) {
        const spoiler = buildSpoiler(spoilerItem.id, body.mount);
        const paint = mergeKeep([body.paint, spoiler.paint]);
        const trim = mergeKeep([chassis, body.trim, spoiler.trim, torso]);
        const glow = mergeKeep([body.glow, spoiler.glow]);
        for (const g of [paint, trim, glow]) {
          expect(attrs(g)).toBe('color,position,surface');
          expect(finite(g)).toBe(true);
        }
        counts[`${bodyItem.id}/${spoilerItem.id}`] = tris(paint) + tris(trim) + tris(glow) + tris(body.tail) + tris(body.exhaust);
      }
    }
    // Eight karts share the screen: keep each body well under 10k triangles before wheels and head.
    for (const [combo, n] of Object.entries(counts)) expect(n, combo).toBeLessThan(10_000);
  });

  it('builds every wheel style and driver head', () => {
    for (const item of cosmeticsIn('wheels')) {
      const { geometry, glow } = buildWheel(item, cfg.wheels.radius, cfg.wheels.width);
      expect(attrs(geometry)).toBe('color,position,surface');
      expect(finite(geometry)).toBe(true);
      expect(tris(geometry), item.id).toBeLessThan(2500);
      expect(!!glow, item.id).toBe(!!item.glow);
    }
    for (const item of cosmeticsIn('driver')) {
      const head = buildHead(item);
      expect(tris(head.trim), item.id).toBeGreaterThan(0);
      expect(tris(head.glow), item.id).toBeGreaterThan(0);
      expect(finite(head.trim) && finite(head.glow)).toBe(true);
      expect(attrs(buildTorso(item))).toBe('color,position,surface');
    }
  });

  it('knows every paint finish and decal pattern in the catalogue', () => {
    for (const item of cosmeticsIn('paint')) expect(FINISHES[item.finish], item.id).toBeDefined();
    for (const item of cosmeticsIn('decal')) expect(DECAL_PATTERNS[item.pattern], item.id).toBeDefined();
  });
});

/** Vertices of a geometry that sit inside a class's wheels at rest (body space, so / scale). */
function insideWheels(g, cfg) {
  const s = cfg.model.scale;
  const wc = cfg.wheels;
  const hubY = (wc.y - cfg.suspension.restLength * 0.6) / s;
  const r = wc.radius / s;
  const half = wc.width / 2 / s;
  const a = g.attributes.position.array;
  const hits = [];
  for (let i = 0; i < a.length; i += 3) {
    const [x, y, z] = [a[i], a[i + 1], a[i + 2]];
    for (const hz of [wc.zFront / s, wc.zRear / s]) {
      if (Math.abs(Math.abs(x) - wc.x / s) < half && Math.hypot(y - hubY, z - hz) < r) hits.push([x, y, z]);
    }
  }
  return hits;
}

describe('vehicle class kits', () => {
  it('builds a chassis for every class and a kit for every class but the plain Phantom', () => {
    for (const v of VEHICLE_LIST) {
      const chassis = buildChassis(v);
      expect(attrs(chassis)).toBe('color,position,surface');
      expect(finite(chassis), v.id).toBe(true);
      const kit = buildKit(v.model.kit);
      if (v.id === DEFAULT_VEHICLE_ID) {
        expect(kit).toBeNull();
        continue;
      }
      let total = 0;
      for (const key of ['paint', 'trim', 'glow']) {
        expect(attrs(kit[key]), `${v.id} ${key}`).toBe('color,position,surface');
        expect(finite(kit[key]), `${v.id} ${key}`).toBe(true);
        total += tris(kit[key]);
      }
      expect(tris(kit.trim), v.id).toBeGreaterThan(0);
      // The kit sits on top of the body: keep it light.
      expect(total, v.id).toBeLessThan(4000);
    }
  });

  it('keeps every kit clear of the wheels', () => {
    // (The chassis is left out: its suspension arms reach into the hubs on purpose.)
    for (const v of VEHICLE_LIST.filter((c) => !c.model.hover && c.id !== DEFAULT_VEHICLE_ID)) {
      const kit = buildKit(v.model.kit);
      for (const key of ['paint', 'trim', 'glow']) expect(insideWheels(kit[key], v), `${v.id} ${key}`).toEqual([]);
    }
  });

  it('gives the Hover Runner thruster pods in the equipped wheels\' colours instead of wheels', () => {
    const hover = VEHICLE_LIST.find((c) => c.model.hover);
    expect(hover.id).toBe('hover-runner');
    for (const item of cosmeticsIn('wheels')) {
      const pod = buildHoverPod(item, hover.wheels.radius);
      expect(attrs(pod.geometry)).toBe('color,position,surface');
      expect(finite(pod.geometry) && finite(pod.glow), item.id).toBe(true);
      expect(tris(pod.geometry) + tris(pod.glow), item.id).toBeLessThan(1500);
    }
    // The glow ring takes the hub colour, so two wheel items give two different pods.
    const [a, b] = cosmeticsIn('wheels').filter((w) => w.hub).slice(0, 2);
    const colour = (item) => [...buildHoverPod(item, hover.wheels.radius).glow.attributes.color.array.slice(0, 3)];
    if (a && b && a.hub !== b.hub) expect(colour(a)).not.toEqual(colour(b));
  });
});
