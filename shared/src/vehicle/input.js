// Driver input: the only thing a client sends to the simulation.
// sanitizeInput also guards the future server against bad or hostile input.
//
// ability and cycle are held buttons; the ability system acts on the press edge.
// slot (-1, or a slot index) selects that ability slot directly, used by
// touch slot buttons, the 1-3 keys and bots.

export function createInput() {
  return { throttle: 0, steer: 0, handbrake: false, nitro: false, recover: false, ability: false, cycle: false, slot: -1 };
}

const axis = (v) => {
  const n = Number(v);
  if (!Number.isFinite(n)) return 0;
  return n < -1 ? -1 : n > 1 ? 1 : n;
};

const slotIndex = (v) => (Number.isInteger(v) && v >= 0 && v < 8 ? v : -1);

export function sanitizeInput(raw, out = createInput()) {
  const src = raw || {};
  out.throttle = axis(src.throttle);
  out.steer = axis(src.steer);
  out.handbrake = src.handbrake === true;
  out.nitro = src.nitro === true;
  out.recover = src.recover === true;
  out.ability = src.ability === true;
  out.cycle = src.cycle === true;
  out.slot = slotIndex(src.slot);
  return out;
}
