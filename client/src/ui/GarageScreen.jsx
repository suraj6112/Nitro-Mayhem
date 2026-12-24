import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  COSMETIC_CATEGORIES, VEHICLE_LIST, VEHICLE_STATS, cosmeticsIn, getCosmetic, getVehicleConfig, vehicleRatings,
} from '@nitro/shared';
import { THUMB_CATEGORIES } from '../garage/GarageView.js';
import { useGameStore } from './store.js';
import { CategoryIcon, Coin, ItemSwatch, ProfileChip, itemAction, unlockText, vehicleAction } from './progression.jsx';

// The first tab picks the vehicle class; the others are cosmetics.
const TABS = [{ id: 'vehicle', name: 'Vehicles', single: 'Vehicle' }, ...COSMETIC_CATEGORIES];

const NOTICE_MS = 2600;
// A card's picture: a class card shows that class; a cosmetic card shows the item on the class driven.
const thumbKey = (category, id, vehicle) => `${category}:${category === 'vehicle' ? id : vehicle}:${id}`;
const FINISH_TEXT = { gloss: 'Gloss', metallic: 'Metallic', matte: 'Matte', chrome: 'Chrome', neon: 'Glowing neon' };
const describe = (item) => item.description ?? (item.category === 'paint' ? `${FINISH_TEXT[item.finish] ?? 'Gloss'} finish.` : '');
const FAIL_TEXT = {
  coins: 'Not enough coins yet.',
  level: 'Your level is too low for this one.',
  'not-for-sale': 'This one is earned, not bought.',
  locked: 'Unlock it first.',
  owned: 'You already own it.',
  unknown: 'That item does not exist.',
};

/** Six bars from 1 to 5: how a class compares with the others. */
function StatBars({ id }) {
  const ratings = vehicleRatings(id);
  return (
    <div className="stat-bars" data-testid="vehicle-stats">
      {VEHICLE_STATS.map((s) => (
        <div key={s.id} className="stat-row" aria-label={`${s.label} ${ratings[s.id]} of 5`}>
          <span className="stat-label">{s.label}</span>
          <span className="stat-pips">
            {[1, 2, 3, 4, 5].map((n) => <i key={n} className={n <= ratings[s.id] ? 'on' : ''} />)}
          </span>
        </div>
      ))}
    </div>
  );
}

/**
 * The garage: pick a vehicle class, browse every cosmetic, preview either on the
 * turntable (owned or not), and buy or equip it. Leaving puts the equipped look back.
 */
export default function GarageScreen({ game }) {
  const profile = useGameStore((s) => s.profile);
  const buyItem = useGameStore((s) => s.buyItem);
  const equipItem = useGameStore((s) => s.equipItem);
  const chooseVehicle = useGameStore((s) => s.chooseVehicle);
  const [category, setCategory] = useState('vehicle');
  const [selected, setSelected] = useState(() => ({ ...profile.equipped }));
  const [vehicleId, setVehicleId] = useState(profile.vehicle);
  const [notice, setNotice] = useState(null);
  const [thumbs, setThumbs] = useState({});
  const panel = useRef(null);
  const back = useRef(null);

  const isVehicle = category === 'vehicle';
  const items = useMemo(() => (category === 'vehicle' ? VEHICLE_LIST : cosmeticsIn(category)), [category]);
  const item = isVehicle ? getVehicleConfig(vehicleId) : getCosmetic(selected[category]) ?? items[0];
  const action = isVehicle ? vehicleAction(profile, item) : itemAction(profile, item);
  // The turntable shows the class being browsed, or the one the player drives.
  const shownVehicle = isVehicle ? vehicleId : profile.vehicle;
  const preview = useMemo(
    () => (category === 'vehicle' ? profile.equipped : { ...profile.equipped, [category]: item.id }),
    [profile.equipped, category, item.id],
  );

  useEffect(() => {
    game.garage.setLook(preview, shownVehicle);
  }, [game, preview, shownVehicle]);
  useEffect(() => {
    game.garage.setFocus(category);
  }, [game, category]);

  // Small 3D renders for the cards, made after the tab has painted.
  useEffect(() => {
    if (!THUMB_CATEGORIES.has(category)) return undefined;
    const frame = requestAnimationFrame(() => {
      const out = {};
      for (const it of items) {
        const url = category === 'vehicle'
          ? game.garage.thumbnail(profile.equipped, category, it.id)
          : game.garage.thumbnail({ ...profile.equipped, [category]: it.id }, category, profile.vehicle);
        if (url) out[thumbKey(category, it.id, profile.vehicle)] = url;
      }
      setThumbs((t) => ({ ...t, ...out }));
    });
    return () => cancelAnimationFrame(frame);
  }, [game, category, items, profile.equipped, profile.vehicle]);

  // The 3D preview fills the space the panel leaves free.
  useLayoutEffect(() => {
    const el = panel.current;
    if (!el) return undefined;
    const apply = () => {
      const r = el.getBoundingClientRect();
      const w = window.innerWidth || 1;
      game.garage.setFrame(0, r.left / w);
    };
    apply();
    const ro = new ResizeObserver(apply);
    ro.observe(el);
    window.addEventListener('resize', apply);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', apply);
    };
  }, [game]);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') game.closeGarage();
    };
    window.addEventListener('keydown', onKey);
    back.current?.focus({ preventScroll: true });
    return () => window.removeEventListener('keydown', onKey);
  }, [game]);

  useEffect(() => {
    if (!notice) return undefined;
    const t = setTimeout(() => setNotice(null), NOTICE_MS);
    return () => clearTimeout(t);
  }, [notice]);

  const choose = (id) => (isVehicle ? setVehicleId(id) : setSelected((s) => ({ ...s, [category]: id })));
  const act = () => {
    if (isVehicle) {
      const r = chooseVehicle(item.id);
      setNotice(r.ok ? { tone: 'ok', text: `${item.name} selected for your next match.` } : { tone: 'bad', text: FAIL_TEXT[r.reason] });
    } else if (action.state === 'owned') {
      const r = equipItem(item.id);
      setNotice(r.ok ? { tone: 'ok', text: `${item.name} equipped.` } : { tone: 'bad', text: FAIL_TEXT[r.reason] });
    } else if (action.state === 'buy') {
      const r = buyItem(item.id);
      if (r.ok) {
        equipItem(item.id);
        game.audio.ui('pickupAbility');
        const extra = r.achievements?.length ? ` Achievement: ${r.achievements.map((a) => a.name).join(', ')}!` : '';
        setNotice({ tone: 'ok', text: `${item.name} bought and equipped.${extra}` });
      } else {
        setNotice({ tone: 'bad', text: FAIL_TEXT[r.reason] });
      }
    }
  };

  const cat = TABS.find((c) => c.id === category);
  return (
    <div className="garage-screen" data-testid="garage">
      <header className="garage-top">
        <button type="button" className="btn btn-ghost garage-back" data-sound="back" ref={back} onClick={() => game.closeGarage()}>
          <span>Back</span>
        </button>
        <h2 className="garage-title">Garage</h2>
        <ProfileChip compact />
      </header>
      <div className="garage-hint" aria-hidden="true">
        {isVehicle ? 'Drag to turn · Every class drives differently' : 'Drag to turn · Cosmetics never change how a kart drives'}
      </div>

      <section className="panel garage-panel" ref={panel} aria-label="Customize your kart">
        <div className="garage-tabs" role="tablist" aria-label="Categories">
          {TABS.map((c) => (
            <button
              key={c.id}
              type="button"
              role="tab"
              aria-selected={c.id === category}
              className={`garage-tab ${c.id === category ? 'active' : ''}`}
              title={c.name}
              onClick={() => setCategory(c.id)}
            >
              <CategoryIcon category={c.id} />
              <span className="garage-tab-label">{c.name}</span>
            </button>
          ))}
        </div>

        <h3 className="garage-cat-name">{cat.name}</h3>
        <div className="garage-items" role="listbox" aria-label={cat.name}>
          {items.map((it) => {
            const a = isVehicle ? vehicleAction(profile, it) : itemAction(profile, it);
            const owned = a.state === 'equipped' || a.state === 'owned';
            const thumb = THUMB_CATEGORIES.has(category) ? thumbs[thumbKey(category, it.id, profile.vehicle)] : null;
            return (
              <button
                key={it.id}
                type="button"
                role="option"
                aria-selected={it.id === item.id}
                className={`garage-item state-${a.state} ${it.id === item.id ? 'selected' : ''}`}
                data-item={it.id}
                onClick={() => choose(it.id)}
              >
                {thumb
                  ? <img className="swatch-thumb" src={thumb} alt="" draggable="false" />
                  : isVehicle ? <span className="swatch swatch-vehicle" /> : <ItemSwatch item={it} />}
                <span className="garage-item-name">{it.name}</span>
                <span className={`garage-item-badge ${owned ? 'owned' : 'locked'}`}>
                  {a.price && <Coin />}
                  {a.short}
                </span>
              </button>
            );
          })}
        </div>

        <div className="garage-detail" data-testid="garage-detail">
          <div className="garage-detail-text">
            <div className="garage-detail-name">{item.name}</div>
            {isVehicle && <div className="garage-detail-tagline">{item.tagline}</div>}
            <div className="garage-detail-desc">{describe(item)}</div>
            {isVehicle && <StatBars id={item.id} />}
            <div className="garage-detail-unlock">
              {isVehicle ? (item.unlockLevel > 1 ? `Unlocks at level ${item.unlockLevel}` : 'Starter vehicle') : unlockText(item)}
            </div>
          </div>
          <button
            type="button"
            className={`btn ${action.state === 'buy' ? 'btn-primary' : 'btn-secondary'} garage-action`}
            disabled={!action.enabled}
            onClick={act}
            data-testid="garage-action"
          >
            <span>{action.state === 'buy' && <Coin />}{action.label}</span>
          </button>
          <div className={`garage-notice ${notice ? `show ${notice.tone}` : ''}`} role="status" aria-live="polite">{notice?.text ?? ''}</div>
        </div>
      </section>
    </div>
  );
}
