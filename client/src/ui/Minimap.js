/**
 * Top-down minimap drawn on a 2D canvas: the arena layout is painted once, then
 * karts and ability pods are drawn over it a few times a second. North is up.
 */
// Ground pieces: the dark background stands for the floor.
const HIDDEN_STYLES = new Set(['floor', 'coreFloor', 'lavaBed', 'bank']);

export class Minimap {
  constructor(arena) {
    this.arena = arena;
    this.half = arena.halfSize + 2;
    this.canvas = null;
    this.base = null;
    this.size = 0;
  }

  attach(canvas) {
    this.canvas = canvas;
    this.ctx = canvas ? canvas.getContext('2d') : null;
    this.size = 0;
  }

  toMap(x, z) {
    const s = this.size / (this.half * 2);
    return [(x + this.half) * s, (z + this.half) * s];
  }

  paintBase() {
    const size = this.size;
    const base = document.createElement('canvas');
    base.width = size;
    base.height = size;
    const c = base.getContext('2d');
    const s = size / (this.half * 2);
    c.fillStyle = 'rgba(6, 10, 28, 0.78)';
    c.fillRect(0, 0, size, size);
    c.save();
    c.translate(size / 2, size / 2);
    c.scale(s, s);
    const arena = this.arena;
    // Lava first: everything that crosses it is drawn on top.
    if (arena.lava) {
      c.fillStyle = 'rgba(255, 84, 20, 0.6)';
      for (const zn of arena.lava.zones) c.fillRect(zn.x0, zn.z0, zn.x1 - zn.x0, zn.z1 - zn.z0);
    }
    const wall = arena.theme.accent ? `${arena.theme.accent}cc` : 'rgba(25, 227, 255, 0.8)';
    for (const p of arena.staticPieces) {
      if (p.id === 'floor' || HIDDEN_STYLES.has(p.style)) continue;
      const [x, , z] = p.pos;
      if (p.type === 'cylinder') {
        if (p.radius < 0.9) continue;
        c.fillStyle = p.style === 'coreTower' ? '#19e3ff' : p.style === 'reactor' ? '#ff7a1a' : 'rgba(141, 157, 204, 0.75)';
        c.beginPath();
        c.arc(x, z, Math.max(1.4, p.radius), 0, Math.PI * 2);
        c.fill();
        continue;
      }
      const [w, , l] = p.size;
      c.save();
      c.translate(x, z);
      c.rotate(-(p.yaw || 0));
      if (p.style === 'outerWall') c.fillStyle = wall;
      else if (p.style === 'platform') c.fillStyle = 'rgba(39, 54, 112, 0.95)';
      else if (p.style === 'bridge') c.fillStyle = 'rgba(176, 150, 132, 0.85)';
      else if (p.style === 'deck') c.fillStyle = 'rgba(110, 112, 124, 0.9)';
      else if (p.type === 'ramp') c.fillStyle = 'rgba(255, 122, 26, 0.55)';
      else if (p.style === 'rail') c.fillStyle = 'rgba(255, 122, 26, 0.8)';
      else c.fillStyle = 'rgba(141, 157, 204, 0.6)';
      c.fillRect(-w / 2, -l / 2, w, l);
      c.restore();
    }
    for (const m of arena.movers) {
      if (m.type !== 'lift') continue;
      const [w, , l] = m.size;
      c.fillStyle = 'rgba(255, 210, 26, 0.85)';
      c.fillRect(m.pos[0] - w / 2, m.pos[2] - l / 2, w, l);
    }
    c.fillStyle = 'rgba(255, 170, 90, 0.8)';
    for (const cr of arena.crumblers || []) {
      for (const t of cr.tiles) c.fillRect(t.pos[0] - t.size[0] / 2, t.pos[2] - t.size[2] / 2 + 0.3, t.size[0], t.size[2] - 0.6);
    }
    c.fillStyle = 'rgba(255, 51, 51, 0.55)';
    for (const v of arena.vents || []) {
      c.beginPath();
      c.arc(v.pos[0], v.pos[2], v.radius, 0, Math.PI * 2);
      c.fill();
    }
    c.fillStyle = 'rgba(255, 51, 85, 0.35)';
    for (const m of arena.movers) {
      if (m.type === 'lift') continue;
      const [x, , z] = m.pivot || m.pos;
      const r = m.type === 'sweeper' ? m.armLength : m.amplitude + 3;
      c.beginPath();
      c.arc(x, z, r, 0, Math.PI * 2);
      c.fill();
    }
    c.restore();
    this.base = base;
  }

  /** karts: [{ x, z, yaw, paint, isPlayer, alive }]; pods: [{ x, z, available }]. */
  draw(karts, pods) {
    const canvas = this.canvas;
    if (!canvas || !this.ctx) return;
    const size = canvas.width;
    if (size !== this.size || !this.base) {
      this.size = size;
      this.paintBase();
    }
    const c = this.ctx;
    c.clearRect(0, 0, size, size);
    c.drawImage(this.base, 0, 0);
    const unit = size / 160;

    c.fillStyle = '#ff2bd6';
    for (const p of pods) {
      if (!p.available) continue;
      const [x, y] = this.toMap(p.x, p.z);
      c.fillRect(x - unit * 1.4, y - unit * 1.4, unit * 2.8, unit * 2.8);
    }
    // Rivals first, the player last so it is always on top.
    for (let pass = 0; pass < 2; pass++) {
      for (const k of karts) {
        if (!k.alive || k.isPlayer !== (pass === 1)) continue;
        const [x, y] = this.toMap(k.x, k.z);
        c.save();
        c.translate(x, y);
        c.rotate(-k.yaw);
        const r = (k.isPlayer ? 4.2 : 3.2) * unit;
        c.beginPath();
        c.moveTo(0, -r * 1.25);
        c.lineTo(r * 0.85, r * 0.9);
        c.lineTo(-r * 0.85, r * 0.9);
        c.closePath();
        c.fillStyle = k.paint;
        c.fill();
        c.lineWidth = Math.max(1, unit * (k.isPlayer ? 1.1 : 0.7));
        c.strokeStyle = k.isPlayer ? '#ffffff' : 'rgba(5, 8, 22, 0.9)';
        c.stroke();
        c.restore();
      }
    }
  }
}
