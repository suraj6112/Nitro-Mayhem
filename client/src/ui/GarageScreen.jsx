import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { COSMETIC_CATEGORIES, cosmeticsIn, getCosmetic } from '@nitro/shared';
import { THUMB_CATEGORIES } from '../garage/GarageView.js';
import { useGameStore } from './store.js';
import { CategoryIcon, Coin, ItemSwatch, ProfileChip, itemAction, unlockText } from './progression.jsx';

const NOTICE_MS = 2600;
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

/**
 * The garage: browse every cosmetic, preview it on the turntable (owned or not), and
 * buy or equip it. Leaving puts the equipped look back on the kart.
 */
export default function GarageScreen({ game }) {
  const profile = useGameStore((s) => s.profile);
  const buyItem = useGameStore((s) => s.buyItem);
  const equipItem = useGameStore((s) => s.equipItem);
  const [category, setCategory] = useState('body');
  const [selected, setSelected] = useState(() => ({ ...profile.equipped }));
  const [notice, setNotice] = useState(null);
  const [thumbs, setThumbs] = useState({});
  const panel = useRef(null);
  const back = useRef(null);

  const items = useMemo(() => cosmeticsIn(category), [category]);
  const item = getCosmetic(selected[category]) ?? items[0];
  const action = itemAction(profile, item);
  const preview = useMemo(() => ({ ...profile.equipped, [category]: item.id }), [profile.equipped, category, item.id]);

  useEffect(() => {
    game.garage.setLook(preview);
  }, [game, preview]);
  useEffect(() => {
    game.garage.setFocus(category);
  }, [game, category]);

  // Small 3D renders for the cards, made after the tab has painted.
  useEffect(() => {
    if (!THUMB_CATEGORIES.has(category)) return undefined;
    const frame = requestAnimationFrame(() => {
      const out = {};
      for (const it of items) {
        const url = game.garage.thumbnail({ ...profile.equipped, [category]: it.id }, category);
        if (url) out[it.id] = url;
      }
      setThumbs((t) => ({ ...t, ...out }));
    });
    return () => cancelAnimationFrame(frame);
  }, [game, category, items, profile.equipped]);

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

  const choose = (id) => setSelected((s) => ({ ...s, [category]: id }));
  const act = () => {
    if (action.state === 'owned') {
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

  const cat = COSMETIC_CATEGORIES.find((c) => c.id === category);
  return (
    <div className="garage-screen" data-testid="garage">
      <header className="garage-top">
        <button type="button" className="btn btn-ghost garage-back" data-sound="back" ref={back} onClick={() => game.closeGarage()}>
          <span>Back</span>
        </button>
        <h2 className="garage-title">Garage</h2>
        <ProfileChip compact />
      </header>
      <div className="garage-hint" aria-hidden="true">Drag to turn · Nothing here changes how a kart drives</div>

      <section className="panel garage-panel" ref={panel} aria-label="Customize your kart">
        <div className="garage-tabs" role="tablist" aria-label="Categories">
          {COSMETIC_CATEGORIES.map((c) => (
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
            const a = itemAction(profile, it);
            const owned = a.state === 'equipped' || a.state === 'owned';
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
                {THUMB_CATEGORIES.has(category) && thumbs[it.id]
                  ? <img className="swatch-thumb" src={thumbs[it.id]} alt="" draggable="false" />
                  : <ItemSwatch item={it} />}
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
            <div className="garage-detail-desc">{describe(item)}</div>
            <div className="garage-detail-unlock">{unlockText(item)}</div>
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
