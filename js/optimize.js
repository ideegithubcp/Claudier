// UI glue between the pure engine (engine.js) and the app state.
import { state } from './state.js';
import { saveS } from './storage.js';
import { escHtml, escAttr } from './ui.js';
import { activeWalletCards, allWalletCards } from './cards.js';
import { rankWallet, walletAlerts, resolvedChoices, quarterKey } from './engine.js';

export function optimizerReady() {
  return !!state.RULES && activeWalletCards().length > 0;
}

export function currentAmount() {
  const v = parseFloat(document.getElementById('amt-input')?.value || '');
  return Number.isFinite(v) && v > 0 ? v : 0;
}

export function engineCtx(extra = {}) {
  return {
    rules: state.RULES,
    choices: state.choices,
    spend: state.spend,
    keepAlive: state.keepAlive,
    now: new Date(),
    ...extra,
  };
}

export function rankFor(entry, amount = 0) {
  return rankWallet(activeWalletCards(), entry, engineCtx({ amount }));
}

// Best wallet pick for a vendor entry (used by quick tiles + Insights matrix)
export function bestFor(entry) {
  if (!optimizerReady() || !entry) return null;
  return rankFor(entry).ranked[0] || null;
}

const GENERIC_TAGS = {
  'Hotels / Lodging': ['Travel', 'Hotel'],
  'Airlines / Flights': ['Travel', 'Airline'],
  'Car Rental': ['Travel', 'CarRental'],
  'Gym / Fitness': ['Fitness'],
  'Parking': ['Transit'],
  'Rent / Housing': ['Rent'],
};
export function pseudoEntry(vendor, catName) {
  return { names: [String(vendor).toLowerCase()], cat: catName, tags: GENERIC_TAGS[catName] || [] };
}

function ownersBadge(owners) {
  if (!owners?.length) return '';
  return `<span class="owner-badge">+ ${escHtml(owners.join(', '))}</span>`;
}

function resultCard(rank, r, cat, vendor) {
  const rankClass = rank === 1 ? 'r1' : rank === 2 ? 'r2' : rank === 3 ? 'r3' : 'rX';
  const lines = [r.capText, r.thresholdText, ...(r.notes || [])].filter(Boolean);
  return `<div class="card-result ${rank === 1 ? 'best' : ''}" role="button" tabindex="0" aria-label="Log ${escAttr(r.card.name)}"
    data-card="${escAttr(r.card.name)}" data-card-id="${escAttr(r.baseId)}" data-pool="${escAttr(r.pool || '')}"
    data-cat="${escAttr(cat)}" data-vendor="${escAttr(vendor)}">
    <div class="rank-c ${rankClass}">${rank}</div>
    <div style="flex:1;min-width:0;">
      <div class="res-name">${escHtml(r.card.name)}${rank === 1 ? '<span class="best-badge">Best pick</span>' : ''}${ownersBadge(r.owners)}</div>
      <div class="res-earn">→ ${escHtml(r.earnText)} <span class="eff-pct">≈${r.pct}%</span></div>
      <div class="res-why">${escHtml(r.why)}</div>
      ${lines.map(l => `<div class="res-note">• ${escHtml(l)}</div>`).join('')}
    </div>
    <div class="tap-hint">Tap to log →</div>
  </div>`;
}

export function amountBarHTML() {
  return `<div class="amt-bar">
    <label for="amt-input">Amount (optional)</label>
    <span class="amt-dollar">$</span><input id="amt-input" type="number" inputmode="decimal" min="0" step="0.01" placeholder="0.00"
      onchange="rerankForAmount()" onkeydown="if(event.key==='Enter')rerankForAmount()"/>
    <span class="amt-hint">Logs spend toward caps &amp; thresholds</span>
  </div>`;
}

// Wallet part of a results page. Returns { html, hero } — hero = best ranked result.
export function walletSectionHTML(entry, cat, vendor, amount = 0) {
  const { ranked, ineligible, unmodeled, noRewards } = rankFor(entry, amount);
  let h = '';
  ranked.forEach((r, i) => { h += resultCard(i + 1, r, cat, vendor); });
  if (unmodeled.length) {
    h += `<div class="sec-divider">Also in your wallet — rates not modeled yet</div>`;
    for (const r of unmodeled) {
      h += `<div class="card-result" role="button" tabindex="0" data-card="${escAttr(r.card.name)}" data-card-id="${escAttr(r.card.id)}" data-cat="${escAttr(cat)}" data-vendor="${escAttr(vendor)}">
        <div class="rank-c rX">—</div><div style="flex:1;min-width:0;"><div class="res-name">${escHtml(r.card.name)}</div>
        <div class="res-earn">→ ${escHtml(r.card.earn || 'See card terms')}</div></div><div class="tap-hint">Tap to log →</div></div>`;
    }
  }
  if (ineligible.length || noRewards.length) {
    h += `<div class="sec-divider">Skip here</div><div class="skip-list">`;
    for (const r of ineligible) h += `<div class="skip-item"><strong>${escHtml(r.card.name)}</strong> — ${escHtml(r.ineligible)}</div>`;
    for (const r of noRewards) h += `<div class="skip-item"><strong>${escHtml(r.card.name)}</strong> — ${escHtml(r.role || 'no rewards')}</div>`;
    h += `</div>`;
  }
  return { html: h, hero: ranked[0] || null };
}

export function heroHTML(r, cat, vendor) {
  if (!r) return '';
  return `<div class="quick-hero" data-card="${escAttr(r.card.name)}" data-card-id="${escAttr(r.baseId)}" data-pool="${escAttr(r.pool || '')}"
      data-cat="${escAttr(cat)}" data-vendor="${escAttr(vendor)}" role="button" tabindex="0" aria-label="Log ${escAttr(r.card.name)}">
    <div class="qh-eyebrow">✅ Use this card</div>
    <div class="qh-card">${escHtml(r.card.name)}</div>
    <div class="qh-earn">${escHtml(r.earnText)} · ≈${r.pct}% back</div>
    <div class="qh-foot">${escHtml(r.capText || r.why)} · tap to log →</div>
  </div>
  <div class="results-divider">All options</div>`;
}

// ── Spend + keep-alive logging ──────────────────────────────────────────────

export function recordSpend({ cardId, pool, amount, vendor }) {
  if (!cardId || !(amount > 0)) return false;
  state.spend.unshift({ id: cardId, pool: pool || null, amount, vendor: vendor || '', ts: Date.now() });
  state.spend = state.spend.slice(0, 2000);
  saveS('sr_spend', state.spend);
  return true;
}

export function markKeepAlive(walletId) {
  state.keepAlive[walletId] = Date.now();
  saveS('sr_keepalive', state.keepAlive);
}

// ── Settings: choices + card meta ───────────────────────────────────────────

export function setChoice(cardId, slot, value) {
  state.choices[cardId] = { ...(state.choices[cardId] || {}), [slot]: value };
  saveS('sr_choices', state.choices);
}

export function toggleActivated(cardId, q) {
  const cur = resolvedChoices(state.RULES, state.choices)[cardId]?.activated || {};
  setChoice(cardId, 'activated', { ...cur, [q]: !cur[q] });
}

export function setCardMeta(walletId, patch) {
  const next = { ...(state.cardMeta[walletId] || {}), ...patch };
  for (const k of Object.keys(next)) if (next[k] === false || next[k] === '' || next[k] == null) delete next[k];
  if (Object.keys(next).length) state.cardMeta[walletId] = next; else delete state.cardMeta[walletId];
  saveS('sr_card_meta', state.cardMeta);
}

export function alerts() {
  if (!state.RULES) return [];
  return walletAlerts(allWalletCards(), engineCtx());
}

export { quarterKey, resolvedChoices };
