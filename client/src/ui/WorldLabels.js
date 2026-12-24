import * as THREE from 'three';

const LABEL_RANGE = 70;
const DAMAGE_POOL = 24;
const DAMAGE_LIFE = 0.9;

/**
 * DOM labels that follow 3D positions: a nameplate over every rival kart
 * (name, BOT tag, health bar) and floating damage numbers.
 * Positions are written as transforms once per frame; nothing re-renders React.
 */
export class WorldLabels {
  constructor(container) {
    this.root = document.createElement('div');
    this.root.className = 'world-labels';
    this.root.setAttribute('aria-hidden', 'true');
    container.appendChild(this.root);
    this.plates = new Map();
    this.v = new THREE.Vector3();
    this.damage = [];
    for (let i = 0; i < DAMAGE_POOL; i++) {
      const el = document.createElement('div');
      el.className = 'dmg-number';
      el.style.display = 'none';
      this.root.appendChild(el);
      this.damage.push({ el, active: false, age: 0, x: 0, y: 0, z: 0, drift: 0 });
    }
    this.visible = true;
  }

  /** One nameplate per participant that is not the local player. */
  setParticipants(participants, playerId) {
    for (const plate of this.plates.values()) plate.el.remove();
    this.plates.clear();
    for (const p of participants) {
      if (p.id === playerId) continue;
      const el = document.createElement('div');
      el.className = 'nameplate';
      el.innerHTML = '<div class="np-name"><span class="np-text"></span></div><div class="np-health"><i></i></div>';
      el.querySelector('.np-text').textContent = p.name;
      if (p.isBot) {
        const tag = document.createElement('span');
        tag.className = 'bot-tag';
        tag.textContent = 'BOT';
        el.querySelector('.np-name').prepend(tag);
      }
      el.style.setProperty('--paint', p.paint);
      el.style.display = 'none';
      this.root.appendChild(el);
      this.plates.set(p.id, { el, bar: el.querySelector('.np-health i'), health: -1, shown: false, flags: '' });
    }
  }

  setVisible(on) {
    if (on === this.visible) return;
    this.visible = on;
    this.root.style.display = on ? '' : 'none';
  }

  /** A damage number at a world position. big marks hits by the local player. */
  showDamage(pos, amount, { mine = false, shield = false } = {}) {
    const slot = this.damage.find((d) => !d.active) || this.damage.reduce((a, b) => (a.age > b.age ? a : b));
    slot.active = true;
    slot.age = 0;
    slot.x = pos.x;
    slot.y = pos.y + 1.4;
    slot.z = pos.z;
    slot.drift = (Math.random() - 0.5) * 40;
    slot.el.textContent = shield ? `${amount}` : `-${amount}`;
    slot.el.className = `dmg-number ${mine ? 'mine' : ''} ${shield ? 'shield' : ''} ${amount >= 25 ? 'big' : ''}`;
    slot.el.style.display = '';
  }

  /** views: Map id → { vehicle, view }. Health bars are a share of each kart's own maximum. */
  update(dt, camera, width, height, views) {
    if (!this.visible) return;
    const v = this.v;
    const camPos = camera.position;
    for (const [id, plate] of this.plates) {
      const entry = views.get(id);
      const vehicle = entry?.vehicle;
      let show = false;
      if (vehicle && vehicle.alive) {
        const p = entry.view.root.position;
        v.set(p.x, p.y + 1.55, p.z);
        const dist = v.distanceTo(camPos);
        if (dist < LABEL_RANGE) {
          v.project(camera);
          if (v.z < 1 && v.x > -1.2 && v.x < 1.2 && v.y > -1.2 && v.y < 1.2) {
            show = true;
            const sx = (v.x * 0.5 + 0.5) * width;
            const sy = (-v.y * 0.5 + 0.5) * height;
            const scale = Math.max(0.6, Math.min(1, 14 / dist));
            plate.el.style.transform = `translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0) translate(-50%, -100%) scale(${scale.toFixed(3)})`;
            plate.el.style.opacity = dist > LABEL_RANGE - 15 ? ((LABEL_RANGE - dist) / 15).toFixed(2) : '1';
            const health = Math.round(vehicle.health);
            const maxHealth = vehicle.maxHealth;
            if (health !== plate.health || maxHealth !== plate.maxHealth) {
              plate.health = health;
              plate.maxHealth = maxHealth;
              plate.bar.style.transform = `scaleX(${Math.max(0, health / maxHealth).toFixed(3)})`;
              plate.el.classList.toggle('low', health <= maxHealth * 0.35);
            }
            const fx = vehicle.fx;
            const flags = `${fx.shield > 0 ? 's' : ''}${fx.protect > 0 ? 'p' : ''}${fx.phase > 0 ? 'g' : ''}`;
            if (flags !== plate.flags) {
              plate.flags = flags;
              plate.el.classList.toggle('shielded', fx.shield > 0);
              plate.el.classList.toggle('protected', fx.protect > 0);
              plate.el.classList.toggle('phased', fx.phase > 0);
            }
          }
        }
      }
      if (show !== plate.shown) {
        plate.shown = show;
        plate.el.style.display = show ? '' : 'none';
      }
    }

    for (const d of this.damage) {
      if (!d.active) continue;
      d.age += dt;
      if (d.age >= DAMAGE_LIFE) {
        d.active = false;
        d.el.style.display = 'none';
        continue;
      }
      v.set(d.x, d.y, d.z).project(camera);
      if (v.z >= 1) {
        d.el.style.opacity = '0';
        continue;
      }
      const k = d.age / DAMAGE_LIFE;
      const sx = (v.x * 0.5 + 0.5) * width + d.drift * k;
      const sy = (-v.y * 0.5 + 0.5) * height - 46 * k;
      const pop = k < 0.15 ? 0.7 + (k / 0.15) * 0.5 : 1.2 - Math.min(0.2, (k - 0.15) * 0.5);
      d.el.style.transform = `translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0) translate(-50%, -50%) scale(${pop.toFixed(3)})`;
      d.el.style.opacity = (k > 0.6 ? 1 - (k - 0.6) / 0.4 : 1).toFixed(2);
    }
  }

  clearDamage() {
    for (const d of this.damage) {
      d.active = false;
      d.el.style.display = 'none';
    }
  }

  dispose() {
    this.root.remove();
  }
}
