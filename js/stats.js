import { state } from './state.js';
import { escHtml } from './ui.js';
import { findBestVendor } from './search.js';
import { allWalletCards, activeWalletCards } from './cards.js';
import { loadS } from './storage.js';
import { alerts, bestFor, resolvedChoices, setChoice, toggleActivated, markKeepAlive } from './optimize.js';
import { buildQuick } from './search.js';

const MATRIX_CATS = [
  { cat: 'Dining',          icon: '🍽️', vendor: 'mcdonalds'   },
  { cat: 'Grocery',         icon: '🛒', vendor: 'publix'       },
  { cat: 'Gas',             icon: '⛽', vendor: 'shell'        },
  { cat: 'Travel',          icon: '✈️', vendor: 'delta'        },
  { cat: 'Streaming',       icon: '📺', vendor: 'netflix'      },
  { cat: 'Online Shopping', icon: '📦', vendor: 'amazon'       },
  { cat: 'Drugstore',       icon: '💊', vendor: 'cvs'          },
  { cat: 'Rideshare',       icon: '🚕', vendor: 'uber'         },
  { cat: 'Coffee',          icon: '☕', vendor: 'starbucks'    },
  { cat: 'Phone / Wireless',icon: '📱', vendor: 'att'          },
  { cat: 'Utilities',       icon: '⚡', vendor: 'duke energy'  },
  { cat: 'Entertainment',   icon: '🎬', vendor: 'amc'          },
];

function buildBestCatHTML() {
  const hasWallet = state.myCardIds.length > 0 || state.customCards.length > 0;
  const wallet = hasWallet ? activeWalletCards() : [];
  const walletNames = hasWallet ? new Set(wallet.map(c => c.name)) : null;

  let h = `<div class="stats-section">
    <div class="stats-section-title">📊 Best Card Per Category</div>
    <div class="stats-sub">${hasWallet ? 'Your top-earning card for each spend category' : 'Add cards to MyWallet for personalized picks'}</div>
    <div class="matrix-grid">`;

  for (const { cat, icon, vendor } of MATRIX_CATS) {
    const entry = findBestVendor(vendor);
    if (!entry?.recs?.length) continue;
    const eng = bestFor(entry);
    if (eng) {
      h += `<div class="matrix-row">
        <div class="matrix-cat">${icon}<span>${escHtml(cat)}</span></div>
        <div class="matrix-info">
          <div class="matrix-card-name">${escHtml(eng.card.name)}</div>
          <div class="matrix-earn">${escHtml(eng.earnText)} · ≈${eng.pct}%</div>
        </div>
      </div>`;
      continue;
    }

    let ownedRec = null;
    let isBase = false;
    if (walletNames) {
      // Best wallet card with a vendor-specific bonus for this category
      ownedRec = entry.recs.find(r => walletNames.has(r.card)) || null;
      if (!ownedRec && wallet.length) {
        // No bonus card — show best wallet card at base earn rate
        const baseCard = wallet[0];
        ownedRec = { card: baseCard.name, earn: 'Base earn rate' };
        isBase = true;
      }
    }
    const topRec = ownedRec || entry.recs[0];
    if (!topRec) continue;
    const owned = !!ownedRec || !hasWallet;
    h += `<div class="matrix-row${owned && !isBase ? '' : isBase ? ' matrix-base' : ' matrix-dimmed'}">
      <div class="matrix-cat">${icon}<span>${escHtml(cat)}</span></div>
      <div class="matrix-info">
        <div class="matrix-card-name">${escHtml(topRec.card)}</div>
        <div class="matrix-earn">${escHtml(topRec.earn)}${isBase ? ' <span class="matrix-base-tag">base</span>' : ''}</div>
      </div>
      ${!owned ? '<div class="matrix-no-match">Not in wallet</div>' : ''}
    </div>`;
  }

  h += `</div></div>`;
  return h;
}

function buildUsageHTML() {
  const taps = loadS('sr_taps', []);
  if (!taps.length) {
    return `<div class="stats-section">
      <div class="stats-section-title">🎯 My Card Usage</div>
      <div class="stats-empty">Tap any card in search results to log which card you used — a usage matrix will appear here.</div>
    </div>`;
  }

  const map = {};
  for (const t of taps) {
    if (!t.cat || !t.card) continue;
    if (!map[t.cat]) map[t.cat] = {};
    map[t.cat][t.card] = (map[t.cat][t.card] || 0) + 1;
  }
  const cats  = Object.keys(map);
  const cards = [...new Set(taps.map(t => t.card).filter(Boolean))];
  if (!cats.length) return '';

  let h = `<div class="stats-section">
    <div class="stats-section-hdr">
      <div>
        <div class="stats-section-title">🎯 My Card Usage</div>
        <div class="stats-sub">${taps.length} tap${taps.length !== 1 ? 's' : ''} recorded</div>
      </div>
      <button class="usage-clear-btn" onclick="clearTaps()">Clear</button>
    </div>
    <div class="usage-scroll">
    <table class="usage-table">
      <thead><tr>
        <th class="usage-cat-th">Category</th>
        ${cards.map(c => `<th class="usage-card-th">${escHtml(c)}</th>`).join('')}
      </tr></thead>
      <tbody>`;

  for (const cat of cats) {
    h += `<tr><td class="usage-cat-td">${escHtml(cat)}</td>`;
    for (const card of cards) {
      const count = map[cat][card] || 0;
      h += count
        ? `<td class="usage-cell hit">${count}×</td>`
        : `<td class="usage-cell">—</td>`;
    }
    h += `</tr>`;
  }

  h += `</tbody></table></div></div>`;
  return h;
}


// ── Optimizer: alerts + category picks ──────────────────────────────────────

const money = n => '$' + Math.round(n).toLocaleString('en-US');
const perLbl = p => (p === 'month' ? 'this month' : p === 'quarter' ? 'this quarter' : 'this year');

function cardName(id) {
  return state.CARD_CATALOG.find(c => c.id === id)?.name || id;
}

function selectHTML(cardId, slot, optsKey, value, idx = null) {
  const opts = state.RULES.choices[optsKey] || [];
  const call = idx === null ? `setChoiceUI('${cardId}','${slot}',this.value)` : `setChoiceUI('${cardId}','${slot}',this.value,${idx})`;
  return `<select class="opt-select" onchange="${call}">${opts.map(o =>
    `<option value="${o.id}" ${o.id === value ? 'selected' : ''}>${escHtml(o.label)}</option>`).join('')}</select>`;
}

function buildOptimizerHTML() {
  if (!state.RULES) return '';
  const wallet = activeWalletCards();
  if (!wallet.length) return '';
  const have = new Set(wallet.map(c => c.baseId));
  const ch = resolvedChoices(state.RULES, state.choices);
  const al = alerts();
  let h = `<div class="stats-section opt-section">
    <div class="stats-section-title">🧠 Optimizer</div>
    <div class="stats-sub">What needs attention this month</div><div class="opt-list">`;
  let n = 0;

  for (const a of al.filter(x => x.type === 'keepalive')) {
    n++;
    const owner = a.card.meta?.owner ? ` (${escHtml(a.card.meta.owner)})` : '';
    h += `<div class="opt-item ${a.done ? 'ok' : 'warn'}">
      <div><strong>${escHtml(a.card.name)}${owner}</strong> — keep-alive charge ${a.done ? 'done this month ✓' : 'due this month'}
      <div class="opt-sub">Oldest account — a small monthly charge protects your credit age.${a.last ? ' Last: ' + new Date(a.last).toLocaleDateString() : ''}</div></div>
      ${a.done ? '' : `<button class="opt-btn" onclick="markKeepAliveUI('${a.card.id}')">Mark charged</button>`}
    </div>`;
  }

  for (const a of al.filter(x => x.type === 'rotating')) {
    n++;
    const labels = (a.cats || []).filter(t => !['HomeUtilities', 'InternetTV', 'MovieTheater'].includes(t)).map(t => state.RULES.tagLabels[t] || t);
    h += `<div class="opt-item ${a.activated ? 'ok' : 'warn'}">
      <div><strong>${escHtml(cardName(a.id))}</strong> ${a.q}: ${a.cats ? escHtml(labels.join(', ')) : 'categories not loaded'}
      <div class="opt-sub">${a.activated ? 'Activated ✓' : 'Not activated — 5% only after you activate in the Discover app.'}${a.nextKnown ? '' : ` ${a.nq} categories aren't loaded yet; add them to rules.json once announced.`}</div></div>
      <button class="opt-btn" onclick="toggleActivatedUI('${a.id}','${a.q}')">${a.activated ? 'Undo' : 'I activated it'}</button>
    </div>`;
  }

  for (const a of al.filter(x => x.type === 'threshold')) {
    n++;
    const pct = Math.min(100, Math.round((a.used / a.spend) * 100));
    h += `<div class="opt-item ${a.used >= a.spend ? 'ok' : ''}">
      <div style="flex:1"><strong>${escHtml(cardName(a.id))}</strong> — ${escHtml(a.label)}
      <div class="opt-bar"><div style="width:${pct}%"></div></div>
      <div class="opt-sub">${money(a.used)} of ${money(a.spend)} logged this month. ${a.plan ? 'Plan ON: ranked +2% until you hit it.' : 'Plan OFF: turn on if you route ~$1K/month here.'}</div></div>
      <button class="opt-btn" onclick="setChoiceUI('${a.id}','plan',${!a.plan})">${a.plan ? 'Turn off' : 'Turn on'}</button>
    </div>`;
  }

  for (const a of al.filter(x => x.type === 'cap')) {
    n++;
    const pct = Math.min(100, Math.round((a.used / a.cap) * 100));
    h += `<div class="opt-item ${pct >= 100 ? 'warn' : ''}"><div style="flex:1"><strong>${escHtml(cardName(a.id))}</strong> ${a.rate}% cap: ${money(a.used)} of ${money(a.cap)} ${perLbl(a.period)}
      <div class="opt-bar"><div style="width:${pct}%"></div></div></div></div>`;
  }
  if (!n) h += `<div class="opt-item ok">Nothing needs attention.</div>`;
  h += `</div>`;

  // Category picks
  let picks = '';
  if (have.has('usb_cash')) {
    const five = ch.usb_cash?.five || [];
    picks += `<div class="opt-pick"><div class="opt-pick-lbl">US Bank Cash+ — 5% (pick 2, $2K/qtr)</div>
      ${selectHTML('usb_cash', 'five', 'usb_five', five[0], 0)} ${selectHTML('usb_cash', 'five', 'usb_five', five[1], 1)}</div>
      <div class="opt-pick"><div class="opt-pick-lbl">US Bank Cash+ — 2% everyday</div>${selectHTML('usb_cash', 'two', 'usb_two', ch.usb_cash?.two)}</div>`;
  }
  if (have.has('bofa_custom')) picks += `<div class="opt-pick"><div class="opt-pick-lbl">BofA Customized Cash — 3% choice</div>${selectHTML('bofa_custom', 'three', 'bofa_three', ch.bofa_custom?.three)}</div>`;
  if (have.has('citi_cc')) picks += `<div class="opt-pick"><div class="opt-pick-lbl">Citi Custom Cash — category you're steering to 5% ($500/mo)</div>${selectHTML('citi_cc', 'top', 'citi_cc_top', ch.citi_cc?.top)}</div>`;
  if (picks) h += `<div class="stats-sub" style="margin-top:12px">Your category picks — keep these in sync with the issuer apps</div>${picks}`;

  const retired = allWalletCards().filter(c => c.meta?.retired);
  if (retired.length) h += `<div class="opt-sub" style="margin-top:10px">Retired (not recommended): ${retired.map(c => escHtml(c.name)).join(', ')}</div>`;
  h += `</div>`;
  return h;
}

// ── Spending profile ─────────────────────────────────────────────────────────

function parseEarnRate(earn) {
  const m = String(earn || '').match(/(\d+(?:\.\d+)?)/);
  return m ? parseFloat(m[1]) : 0;
}

function buildSpendingProfileHTML() {
  const taps = loadS('sr_taps', []);
  if (taps.length < 3) return '';

  // Count taps per category; track most-used vendor per category
  const catMap = {};
  for (const t of taps) {
    if (!t.cat) continue;
    if (!catMap[t.cat]) catMap[t.cat] = { count: 0, vendors: {} };
    catMap[t.cat].count++;
    if (t.vendor) catMap[t.cat].vendors[t.vendor] = (catMap[t.cat].vendors[t.vendor] || 0) + 1;
  }

  const topCats = Object.entries(catMap)
    .sort((a, b) => b[1].count - a[1].count)
    .slice(0, 6);

  if (!topCats.length) return '';

  const hasWallet = state.myCardIds.length > 0 || state.customCards.length > 0;
  const wallet = hasWallet ? activeWalletCards() : [];
  const walletNames = new Set(wallet.map(c => c.name));

  let rows = '';
  let rowCount = 0;

  for (const [cat, data] of topCats) {
    // Use most-tapped vendor to look up catalog recs for this category
    const topVendorKey = Object.entries(data.vendors)
      .sort((a, b) => b[1] - a[1])[0]?.[0];
    const entry = topVendorKey ? findBestVendor(topVendorKey) : null;

    const mcMeta = MATRIX_CATS.find(m => m.cat.toLowerCase() === cat.toLowerCase());
    const icon = mcMeta?.icon || '💳';

    const bestCatalogRec = entry?.recs?.[0] || null;
    const bestCatalogRate = bestCatalogRec ? parseEarnRate(bestCatalogRec.earn) : 0;

    let ownedRec = null;
    if (hasWallet) {
      if (entry?.recs) {
        // Best wallet card with a vendor-specific bonus
        ownedRec = entry.recs.find(r => walletNames.has(r.card)) || null;
        if (!ownedRec) {
          // Custom card matching this category
          const cc = wallet.find(c => c.custom && c.cats.some(x => x.toLowerCase() === (entry.cat || '').toLowerCase()));
          if (cc) ownedRec = { card: cc.name, earn: cc.earn };
        }
      }
      if (!ownedRec && wallet.length) {
        // No vendor-specific match — wallet card still earns base rate here
        const baseCard = wallet[0];
        ownedRec = { card: baseCard.name, earn: baseCard.earn || '1× base rate', isBase: true };
      }
    }

    // Base-rate fallback cards are always treated as 1× for gap analysis
    const ownedRate = ownedRec ? (ownedRec.isBase ? 1 : parseEarnRate(ownedRec.earn)) : 0;

    let badge, badgeClass, gapTip = '';
    if (!hasWallet || !ownedRec) {
      if (!bestCatalogRec) continue;
      badge = '➕ No card yet'; badgeClass = 'neutral';
      gapTip = `Best available: ${bestCatalogRec.card} — ${bestCatalogRec.earn}`;
    } else if (ownedRate >= bestCatalogRate * 0.85) {
      badge = '✅ Optimized'; badgeClass = 'good';
    } else if (ownedRate >= 2) {
      badge = '🟡 Decent'; badgeClass = 'ok';
      if (bestCatalogRec && bestCatalogRate > ownedRate + 0.9) {
        gapTip = `${bestCatalogRec.card} earns ${bestCatalogRec.earn}`;
      }
    } else {
      badge = '⚠️ Gap'; badgeClass = 'warn';
      if (bestCatalogRec) gapTip = `Consider: ${bestCatalogRec.card} — ${bestCatalogRec.earn}`;
    }

    rowCount++;
    rows += `<div class="profile-row">
      <div class="profile-row-top">
        <div class="profile-cat-label">
          <span class="profile-icon">${icon}</span>
          <span class="profile-cat-name">${escHtml(cat)}</span>
          <span class="profile-taps">${data.count}×</span>
        </div>
        <span class="profile-badge ${badgeClass}">${badge}</span>
      </div>
      ${ownedRec ? `<div class="profile-card-line">
        <span class="profile-card-name">${escHtml(ownedRec.card)}</span>
        <span class="profile-card-earn">${escHtml(ownedRec.earn)}</span>
      </div>` : ''}
      ${gapTip ? `<div class="profile-gap-tip">→ ${escHtml(gapTip)}</div>` : ''}
    </div>`;
  }

  if (!rowCount) return '';

  return `<div class="stats-section">
    <div class="stats-section-title">🏆 Your Spending Profile</div>
    <div class="stats-sub">Your most-searched categories and how well your wallet covers them</div>
    <div class="profile-list">${rows}</div>
  </div>`;
}

export function renderStatsPanel() {
  const body = document.getElementById('stats-body');
  if (!body) return;
  body.innerHTML = buildOptimizerHTML() + buildBestCatHTML() + buildSpendingProfileHTML() + buildUsageHTML();
}

// ── Handlers bound on window (see app.js) ───────────────────────────────────

export function setChoiceUI(cardId, slot, value, idx = null) {
  if (idx !== null) {
    const cur = [...(resolvedChoices(state.RULES, state.choices)[cardId]?.[slot] || [])];
    cur[idx] = value;
    value = cur;
  }
  setChoice(cardId, slot, value);
  buildQuick();
  renderStatsPanel();
}
export function toggleActivatedUI(cardId, q) { toggleActivated(cardId, q); buildQuick(); renderStatsPanel(); }
export function markKeepAliveUI(walletId) { markKeepAlive(walletId); renderStatsPanel(); }
