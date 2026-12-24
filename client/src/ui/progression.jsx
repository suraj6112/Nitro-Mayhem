import { ACHIEVEMENTS, isOwned, levelInfo, profileLevel } from '@nitro/shared';
import { useGameStore } from './store.js';

// Shared pieces of the progression UI: the level and coins chip, item swatches,
// category icons and the words for how an item unlocks.

const fmt = (n) => Math.round(n).toLocaleString('en-US');
export { fmt };

const ACHIEVEMENT_NAME = new Map(ACHIEVEMENTS.map((a) => [a.id, a.name]));

/** A coin glyph for prices and rewards. */
export function Coin() {
  return <i className="coin" aria-hidden="true" />;
}

/** Level badge, XP bar and coins. */
export function ProfileChip({ compact = false }) {
  const profile = useGameStore((s) => s.profile);
  const info = levelInfo(profile.xp);
  const pct = info.max ? 100 : Math.round((info.into / info.needed) * 100);
  return (
    <div className={`profile-chip ${compact ? 'compact' : ''}`} data-testid="profile-chip">
      <div className="level-badge" aria-label={`Level ${info.level}`}><span>LV</span>{info.level}</div>
      <div className="profile-xp">
        <div className="profile-xp-bar" role="progressbar" aria-label="Experience" aria-valuemin={0} aria-valuemax={info.needed || 1} aria-valuenow={info.max ? 1 : info.into}>
          <div style={{ width: `${pct}%` }} />
        </div>
        <span className="profile-xp-text">{info.max ? 'Max level' : `${fmt(info.into)} / ${fmt(info.needed)} XP`}</span>
      </div>
      <div className="profile-coins" aria-label={`${profile.coins} coins`}><Coin />{fmt(profile.coins)}</div>
    </div>
  );
}

const ICON_PATHS = {
  vehicle: 'M12 3a9 9 0 1 0 0.01 0M12 9.5a2.5 2.5 0 1 0 0.01 0M3.4 10.5h6.1M14.5 10.5h6.1M12 14.5V21',
  body: 'M2 15l2-5h5l2-3h5l3 3h3l1 5zM6 17a2 2 0 1 0 0.01 0M18 17a2 2 0 1 0 0.01 0',
  paint: 'M12 3c3 4 6 7.5 6 11a6 6 0 0 1-12 0c0-3.5 3-7 6-11z',
  wheels: 'M12 3a9 9 0 1 0 0.01 0M12 8a4 4 0 1 0 0.01 0M12 3v5M12 16v5M3 12h5M16 12h5',
  spoiler: 'M2 7h20l-2 3H4zM7 10v8M17 10v8M4 18h16',
  decal: 'M13 2L5 14h6l-2 8 10-13h-6z',
  driver: 'M6 9a6 6 0 0 1 12 0v4H6zM8 11h8M9 17h6v3H9zM12 3V1',
  trail: 'M12 22c-4 0-7-3-7-7 0-4 4-6 4-11 2 2 3 4 3 6 1-1 2-2 2-4 3 3 5 6 5 9 0 4-3 7-7 7z',
  wreck: 'M12 2l2 6 6-3-3 6 6 2-6 2 3 6-6-3-2 6-2-6-6 3 3-6-6-2 6-2-3-6 6 3z',
  victory: 'M7 3h10v5a5 5 0 0 1-10 0zM7 5H3a4 4 0 0 0 4 4M17 5h4a4 4 0 0 1-4 4M12 13v4M8 21h8l-1-4H9z',
};

// Victory animations each get their own little picture.
const VICTORY_PATHS = {
  spin: 'M19 12a7 7 0 1 1-2.05-4.95M19 4v4h-4M8 19h8',
  wheelie: 'M3 19l14-9M5 19a2 2 0 1 0 0.01 0M17 8a2 2 0 1 0 0.01 0M8 15l2-5h5',
  bounce: 'M4 15h16M7 15v4M17 15v4M12 3v8M9 6l3-3 3 3M9 8l3 3 3-3',
  donut: 'M12 5a7 7 0 1 0 7 7M19 5v7h-7M12 12h0.01',
  flip: 'M6 15a6 6 0 1 1 12 0M18 15l2-3M18 15l-3-1M8 19h8',
};

export function CategoryIcon({ category, path }) {
  return (
    <svg className="cat-icon" viewBox="0 0 24 24" aria-hidden="true">
      <path d={path ?? ICON_PATHS[category] ?? ICON_PATHS.body} />
    </svg>
  );
}

/** A small picture of an item for its card. */
export function ItemSwatch({ item }) {
  switch (item.category) {
    case 'paint':
      return <span className={`swatch swatch-paint finish-${item.finish}`} style={{ '--c': item.color }} />;
    case 'decal':
      return <span className={`swatch swatch-decal pattern-${item.pattern}`} style={{ '--c': item.color }}><CategoryIcon category="decal" /></span>;
    case 'wheels':
      return (
        <span className="swatch swatch-wheel" style={{ '--rim': item.rim, '--spoke': item.spokes, '--hub': item.hub }}>
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <circle cx="12" cy="12" r="10.5" className="tyre" />
            <circle cx="12" cy="12" r="7" className="rim" />
            {item.style === 'ring' ? <circle cx="12" cy="12" r="5" className="ring" /> : null}
            {spokes(item.style).map((a) => (
              <line key={a} x1="12" y1="12" x2={12 + Math.cos(a) * 6.5} y2={12 + Math.sin(a) * 6.5} className="spoke" />
            ))}
            <circle cx="12" cy="12" r="2" className="hub" />
          </svg>
        </span>
      );
    case 'driver':
      return <span className="swatch swatch-driver" style={{ '--body': item.body, '--eye': item.eye, '--joint': item.joint }}><i /></span>;
    case 'trail':
      return <span className={`swatch swatch-trail ${item.rainbow ? 'rainbow' : ''}`} style={{ '--a': item.boost, '--b': item.nitro }} />;
    case 'wreck':
      return <span className={`swatch swatch-icon cat-wreck wreck-${item.style}`}><CategoryIcon category="wreck" /></span>;
    case 'victory':
      return <span className="swatch swatch-icon cat-victory"><CategoryIcon category="victory" path={VICTORY_PATHS[item.style]} /></span>;
    default:
      return <span className={`swatch swatch-icon cat-${item.category}`}><CategoryIcon category={item.category} /></span>;
  }
}

function spokes(style) {
  const n = { spokes: 5, turbine: 9, mesh: 10, tri: 3, disc: 0, ring: 4 }[style] ?? 5;
  return Array.from({ length: n }, (_, i) => (i / n) * Math.PI * 2 - Math.PI / 2);
}

/** How an item unlocks, in a few words. */
export function unlockText(item) {
  const u = item.unlock;
  switch (u.type) {
    case 'default':
      return 'Starter item';
    case 'level':
      return `Unlocks at level ${u.level}`;
    case 'coins':
      return u.level > 1 ? `${fmt(u.price)} coins · from level ${u.level}` : `${fmt(u.price)} coins`;
    case 'achievement':
      return `Achievement: ${ACHIEVEMENT_NAME.get(u.achievement) ?? u.achievement}`;
    default:
      return '';
  }
}

/** What the player can do with a vehicle class: driving it, drive it, or the level it needs. */
export function vehicleAction(profile, cfg) {
  if (profile.vehicle === cfg.id) return { state: 'equipped', label: 'Driving', enabled: false, short: 'Driving' };
  if (profileLevel(profile) >= cfg.unlockLevel) return { state: 'owned', label: 'Drive this', enabled: true, short: 'Unlocked' };
  return { state: 'level', label: `Unlocks at level ${cfg.unlockLevel}`, enabled: false, short: `LV ${cfg.unlockLevel}` };
}

/**
 * What the player can do with an item now: equipped, equip, buy, or why not.
 * Returns { state, label, enabled, short } (short is the card's badge).
 */
export function itemAction(profile, item) {
  const equipped = profile.equipped[item.category] === item.id;
  if (equipped) return { state: 'equipped', label: 'Equipped', enabled: false, short: 'Equipped' };
  if (isOwned(profile, item)) return { state: 'owned', label: 'Equip', enabled: true, short: 'Owned' };
  const u = item.unlock;
  if (u.type === 'coins') {
    const level = profileLevel(profile);
    if (level < (u.level ?? 1)) return { state: 'level', label: `Reach level ${u.level}`, enabled: false, short: `LV ${u.level}` };
    if (profile.coins < u.price) {
      return { state: 'coins', label: `Need ${fmt(u.price - profile.coins)} more coins`, enabled: false, short: fmt(u.price), price: true };
    }
    return { state: 'buy', label: `Buy · ${fmt(u.price)}`, enabled: true, short: fmt(u.price), price: true };
  }
  if (u.type === 'level') return { state: 'level', label: `Unlocks at level ${u.level}`, enabled: false, short: `LV ${u.level}` };
  if (u.type === 'achievement') {
    return { state: 'achievement', label: `Earn ${ACHIEVEMENT_NAME.get(u.achievement) ?? 'the achievement'}`, enabled: false, short: 'Earn' };
  }
  return { state: 'locked', label: 'Locked', enabled: false, short: 'Locked' };
}
