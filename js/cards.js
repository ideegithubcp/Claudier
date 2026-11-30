import { state } from './state.js';

export const CC_CATS = [
  'Dining', 'Grocery', 'Gas', 'Travel', 'Streaming', 'Utilities',
  'Wireless', 'Shopping', 'Drugstore', 'Entertainment', 'Rent',
  'Catch-all', 'Balance Transfer', 'Other',
];

export function applyOverrides(c) {
  const ov = state.cardOverrides[c.id];
  if (!ov) return c;
  return {
    ...c,
    af: ov.af !== undefined ? ov.af : c.af,
    tip: ov.tip || c.tip,
    cats: ov.cats?.length ? ov.cats : c.cats,
    earn: ov.earn || c.earn,
    _hasOverride: true,
  };
}

// Wallet ids may carry an instance suffix ("c1_qs#vimala") so the same product
// can be held twice (e.g. you + spouse). baseId is the catalog id.
export function baseIdOf(id) { return String(id).split('#')[0]; }

export function allWalletCards({ includeRetired = true } = {}) {
  const out = [];
  for (const id of state.myCardIds) {
    const c = state.CARD_CATALOG.find(x => x.id === baseIdOf(id));
    if (!c) continue;
    out.push({ ...applyOverrides(c), id, baseId: c.id, meta: state.cardMeta[id] || {} });
  }
  for (const c of state.customCards) out.push({ ...c, baseId: c.id, meta: state.cardMeta[c.id] || {} });
  return includeRetired ? out : out.filter(c => !c.meta.retired);
}

// Cards that should drive recommendations (retired cards excluded)
export function activeWalletCards() { return allWalletCards({ includeRetired: false }); }
