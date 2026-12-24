import { describe, expect, it } from 'vitest';
import { DEFAULT_VEHICLE_ID, VEHICLES, cosmeticsIn } from '@nitro/shared';
import { BODY_BUILDERS, buildChassis } from '../src/vehicles/parts/bodies.js';
import { buildHead, buildTorso } from '../src/vehicles/parts/drivers.js';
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
        expect(attrs(body[key]), `${bodyItem.id} ${key}`).toBe('color,position');
        expect(tris(body[key]), `${bodyItem.id} ${key}`).toBeGreaterThan(0);
        expect(finite(body[key])).toBe(true);
      }
      for (const spoilerItem of cosmeticsIn('spoiler')) {
        const spoiler = buildSpoiler(spoilerItem.id, body.mount);
        const paint = mergeKeep([body.paint, spoiler.paint]);
        const trim = mergeKeep([chassis, body.trim, spoiler.trim, torso]);
        const glow = mergeKeep([body.glow, spoiler.glow]);
        for (const g of [paint, trim, glow]) {
          expect(attrs(g)).toBe('color,position');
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
      expect(attrs(geometry)).toBe('color,position');
      expect(finite(geometry)).toBe(true);
      expect(tris(geometry), item.id).toBeLessThan(2500);
      expect(!!glow, item.id).toBe(!!item.glow);
    }
    for (const item of cosmeticsIn('driver')) {
      const head = buildHead(item);
      expect(tris(head.trim), item.id).toBeGreaterThan(0);
      expect(tris(head.glow), item.id).toBeGreaterThan(0);
      expect(finite(head.trim) && finite(head.glow)).toBe(true);
      expect(attrs(buildTorso(item))).toBe('color,position');
    }
  });

  it('knows every paint finish and decal pattern in the catalogue', () => {
    for (const item of cosmeticsIn('paint')) expect(FINISHES[item.finish], item.id).toBeDefined();
    for (const item of cosmeticsIn('decal')) expect(DECAL_PATTERNS[item.pattern], item.id).toBeDefined();
  });
});
