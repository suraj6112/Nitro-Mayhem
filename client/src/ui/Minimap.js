/**
 * Top-down minimap drawn on a 2D canvas: the arena layout is painted once, then
 * karts and ability pods are drawn over it a few times a second. North is up.
 */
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
    for (const p of this.arena.staticPieces) {
      if (p.id === 'floor') continue;
      const [x, , z] = p.pos;
      if (p.type === 'cylinder') {
        if (p.radius < 0.9) continue;
        c.fillStyle = p.style === 'coreTower' ? '#19e3ff' : 'rgba(141, 157, 204, 0.75)';
        c.beginPath();
        c.arc(x, z, Math.max(1.4, p.radius), 0, Math.PI * 2);
        c.fill();
        continue;
      }
      const [w, , l] = p.size;
      c.save();
      c.translate(x, z);
      c.rotate(-(p.yaw || 0));
      if (p.style === 'outerWall') c.fillStyle = 'rgba(25, 227, 255, 0.8)';
      else if (p.style === 'platform') c.fillStyle = 'rgba(39, 54, 112, 0.95)';
      else if (p.type === 'ramp') c.fillStyle = 'rgba(255, 122, 26, 0.55)';
      else if (p.style === 'rail') c.fillStyle = 'rgba(255, 122, 26, 0.8)';
      else c.fillStyle = 'rgba(141, 157, 204, 0.6)';
      c.fillRect(-w / 2, -l / 2, w, l);
      c.restore();
    }
    c.fillStyle = 'rgba(255, 51, 85, 0.35)';
    for (const m of this.arena.movers) {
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
