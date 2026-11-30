// SwipeRight optimization engine — pure functions, no DOM access.
// Ranks the user's wallet cards for a merchant using numeric rules from rules.json:
// category rates, user-chosen categories, rotating calendars, spending caps,
// spend thresholds, card-network acceptance and point valuations.

export const SUPERSTORE_DROPS_GROCERY = true;

// ── Periods ──────────────────────────────────────────────────────────────────

export function quarterKey(d = new Date()) {
  return `${d.getFullYear()}-Q${Math.floor(d.getMonth() / 3) + 1}`;
}

export function periodKey(period, d = new Date()) {
  if (period === 'month') return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  if (period === 'quarter') return quarterKey(d);
  return String(d.getFullYear());
}

export function nextQuarterKey(d = new Date()) {
  const n = new Date(d.getFullYear(), d.getMonth() + 3, 1);
  return quarterKey(n);
}

// ── Merchant tags ───────────────────────────────────────────────────────────

export function vendorTags(entry) {
  const tags = new Set([entry.cat, ...(entry.tags || [])]);
  if (SUPERSTORE_DROPS_GROCERY && (tags.has('Superstore') || tags.has('Wholesale'))) tags.delete('Grocery');
  if (tags.has('FastFood')) tags.add('Dining');
  if (tags.has('HomeUtilities') || tags.has('InternetTV')) tags.add('Utilities');
  return tags;
}

export function merchantKey(entry) {
  return entry?.names?.[0] || '';
}

// ── Spend log helpers ───────────────────────────────────────────────────────

export function poolKey(baseId, rule, idx) {
  return rule.cap?.pool ? `${rule.cap.pool}` : `${baseId}:${idx}`;
}

export function spentInPeriod(spend, { cardId, pool, period }, now = new Date()) {
  const key = periodKey(period, now);
  let total = 0;
  for (const s of spend || []) {
    if (cardId && s.id !== cardId) continue;
    if (pool && s.pool !== pool) continue;
    if (periodKey(period, new Date(s.ts)) !== key) continue;
    total += Number(s.amount) || 0;
  }
  return total;
}

// ── Choices ─────────────────────────────────────────────────────────────────

export function resolvedChoices(rules, userChoices = {}) {
  const out = JSON.parse(JSON.stringify(rules.defaultChoices || {}));
  for (const [k, v] of Object.entries(userChoices || {})) out[k] = { ...(out[k] || {}), ...v };
  return out;
}

function chosenOptions(rules, choices, baseId, rule) {
  const pick = choices?.[baseId]?.[rule.slot];
  const ids = Array.isArray(pick) ? pick : pick ? [pick] : [];
  const opts = rules.choices?.[rule.options] || [];
  return ids.map(id => opts.find(o => o.id === id)).filter(Boolean);
}

// ── Currency valuation ──────────────────────────────────────────────────────

export function cppFor(rules, currency, activeBaseIds) {
  const c = rules.currencies?.[currency] || { cpp: 1 };
  if (c.boost && c.boost.ifWallet.some(id => activeBaseIds.has(id))) {
    return { cpp: c.boost.cpp, label: c.label, boosted: c.boost.why };
  }
  return { cpp: c.cpp, label: c.label, boosted: null };
}

function fmt(n) { return Number.isInteger(n) ? String(n) : n.toFixed(n < 1 ? 2 : 1).replace(/\.0$/, ''); }
function money(n) { return '$' + Math.round(n).toLocaleString('en-US'); }

function rateText(rate, currency, cppInfo) {
  if (currency === 'cash') return `${fmt(rate)}% cash back`;
  if (currency === 'none') return 'No rewards';
  const eff = rate * cppInfo.cpp;
  return `${fmt(rate)}x ${cppInfo.label}${cppInfo.cpp !== 1 ? ` (≈${fmt(eff)}%)` : ''}`;
}

// ── Rule matching ───────────────────────────────────────────────────────────

function matchRule(rules, choices, baseId, rule, tags, now) {
  const any = list => (list || []).some(t => tags.has(t));
  if (rule.notOn && any(rule.notOn)) return null;

  if (rule.kind === 'choice' || rule.kind === 'top') {
    const opts = chosenOptions(rules, choices, baseId, rule);
    const hit = opts.find(o => any(o.tags));
    if (!hit) return null;
    const what = rule.kind === 'top' ? `${hit.label} (your Custom Cash target)` : `${hit.label} (your chosen ${rule.rate}% category)`;
    return { rate: rule.rate, why: what };
  }

  if (rule.kind === 'rotating') {
    const q = quarterKey(now);
    const cats = rules.rotating?.[rule.calendar]?.[q];
    if (!cats || !any(cats)) return null;
    const activated = !!choices?.[baseId]?.activated?.[q];
    if (rule.activation && !activated) {
      return { rate: null, why: `${q} ${rule.rate}% category — not activated`, warn: `Activate ${q} to earn ${rule.rate}% here` };
    }
    return { rate: rule.rate, why: `${q} rotating ${rule.rate}% category` };
  }

  if (!any(rule.on)) return null;
  const hitTag = rule.on.find(t => tags.has(t));
  return { rate: rule.rate, why: `${rules.tagLabels?.[hitTag] || hitTag}` };
}

// ── Evaluate one card at one merchant ───────────────────────────────────────

export function evaluateCard(card, entry, ctx) {
  const { rules, choices, spend = [], now = new Date(), amount = 0, activeBaseIds } = ctx;
  const baseId = card.baseId || card.id;
  const def = rules.cards?.[baseId];
  if (!def) return { card, modeled: false, baseId };

  const tags = vendorTags(entry);
  const mKey = merchantKey(entry);
  const mRule = rules.merchantRules?.[mKey];

  if (def.onlyAt && !def.onlyAt.some(t => tags.has(t))) {
    return { card, modeled: true, baseId, ineligible: `Only usable at ${def.onlyAt.join(', ')}` };
  }
  if (mRule?.acceptsOnly && !mRule.acceptsOnly.includes(def.network)) {
    return { card, modeled: true, baseId, ineligible: mRule.why };
  }

  const cppInfo = cppFor(rules, def.currency, activeBaseIds);
  const notes = [];
  let best = { rate: def.base, why: def.base > 0 ? (def.baseNote ? `Base rate ${def.baseNote}` : 'Base rate — no bonus here') : (def.role || 'No rewards'), idx: -1 };

  (def.rules || []).forEach((rule, idx) => {
    const m = matchRule(rules, choices, baseId, rule, tags, now);
    if (!m) return;
    if (m.warn) { notes.push(m.warn); return; }
    let rate = m.rate;
    let capText = '';
    let capFrac = 1;
    if (rule.cap) {
      const pool = poolKey(baseId, rule, idx);
      const used = spentInPeriod(spend, { cardId: baseId, pool, period: rule.cap.period }, now);
      const left = Math.max(0, rule.cap.amount - used);
      const per = rule.cap.period === 'month' ? 'this month' : rule.cap.period === 'quarter' ? 'this quarter' : 'this year';
      if (left <= 0) {
        capText = `${rule.rate}% cap reached ${per} (${money(rule.cap.amount)})`;
        rate = def.base; capFrac = 0;
      } else {
        capText = `${money(left)} of ${money(rule.cap.amount)} left at ${fmt(rule.rate)}${def.currency === 'cash' ? '%' : 'x'} ${per}`;
        if (amount > 0 && amount > left) {
          capFrac = left / amount;
          rate = capFrac * rule.rate + (1 - capFrac) * def.base;
          capText += ` — only ${money(left)} of this purchase gets the bonus`;
        }
      }
      if (rate > best.rate || (rate === best.rate && best.idx === -1)) best = { rate, why: m.why, idx, capText, pool, ruleRate: rule.rate, capFrac };
    } else if (rate > best.rate || (rate === best.rate && best.idx === -1)) {
      best = { rate, why: m.why, idx, pool: poolKey(baseId, rule, idx), ruleRate: rule.rate };
    }
  });

  let pct = best.rate * cppInfo.cpp;

  // Spend threshold (e.g. Citi AT&T: $20 credit after $1,000 in a cycle)
  let thresholdText = '';
  if (def.threshold && choices?.[baseId]?.plan) {
    const t = def.threshold;
    const used = spentInPeriod(spend, { cardId: baseId, period: t.period }, now);
    const left = Math.max(0, t.spend - used);
    if (left > 0) {
      const bonusPct = (t.credit / t.spend) * 100;
      const frac = amount > 0 ? Math.min(1, left / amount) : 1;
      pct += bonusPct * frac;
      thresholdText = `+${fmt(bonusPct)}% toward ${t.label} — ${money(left)} to go this month`;
    } else {
      thresholdText = `${t.label}: earned this month ✓`;
    }
  }
  if (cppInfo.boosted && def.currency !== 'cash') notes.push(`Points valued at ${cppInfo.cpp}¢ — ${cppInfo.boosted}`);

  return {
    card, modeled: true, baseId,
    pct: Math.round(pct * 100) / 100,
    rate: best.rate,
    earnText: rateText(best.rate, def.currency, cppInfo),
    why: best.why,
    capText: best.capText || '',
    thresholdText,
    notes,
    pool: best.pool || null,
    noRewards: def.currency === 'none' || (def.base === 0 && best.idx === -1),
    conditional: best.idx === -1 && !!def.baseNote,
    role: def.role || '',
  };
}

// ── Rank a whole wallet ─────────────────────────────────────────────────────

export function rankWallet(walletCards, entry, ctx) {
  const active = walletCards.filter(c => !c.meta?.retired);
  const activeBaseIds = new Set(active.map(c => c.baseId || c.id));
  const fullCtx = { ...ctx, activeBaseIds, choices: resolvedChoices(ctx.rules, ctx.choices) };

  // Group instances of the same product (e.g. you + spouse) into one result
  const groups = new Map();
  for (const c of active) {
    const k = c.baseId || c.id;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(c);
  }

  const ranked = [], unmodeled = [], ineligible = [], noRewards = [];
  for (const [, inst] of groups) {
    const r = evaluateCard(inst[0], entry, fullCtx);
    r.owners = inst.map(c => c.meta?.owner).filter(Boolean);
    if (!r.modeled) unmodeled.push(r);
    else if (r.ineligible) ineligible.push(r);
    else if (r.noRewards) noRewards.push(r);
    else ranked.push(r);
  }
  // Ties: prefer uncapped buckets, then unconditional rates (Apple's 2% needs Apple Pay), then name
  ranked.sort((a, b) => b.pct - a.pct || (a.capText ? 1 : 0) - (b.capText ? 1 : 0) || (a.conditional ? 1 : 0) - (b.conditional ? 1 : 0) || a.card.name.localeCompare(b.card.name));
  return { ranked, unmodeled, ineligible, noRewards, tags: [...vendorTags(entry)] };
}

// ── Wallet-level alerts for the Insights tab ────────────────────────────────

export function walletAlerts(walletCards, ctx) {
  const { rules, spend = [], now = new Date(), keepAlive = {} } = ctx;
  const choices = resolvedChoices(rules, ctx.choices);
  const alerts = [];
  const active = walletCards.filter(c => !c.meta?.retired);
  const baseIds = new Set(active.map(c => c.baseId || c.id));
  const monthKey = periodKey('month', now);

  // Keep-alive cards
  for (const c of active) {
    if (!c.meta?.keepAlive) continue;
    const last = keepAlive[c.id];
    const done = !!last && periodKey('month', new Date(last)) === monthKey;
    alerts.push({ type: 'keepalive', card: c, done, last });
  }

  // Rotating categories: activation + next-quarter readiness
  for (const id of baseIds) {
    const def = rules.cards?.[id];
    for (const rule of def?.rules || []) {
      if (rule.kind !== 'rotating') continue;
      const q = quarterKey(now), nq = nextQuarterKey(now);
      const cats = rules.rotating?.[rule.calendar]?.[q];
      const activated = !!choices?.[id]?.activated?.[q];
      alerts.push({ type: 'rotating', id, q, cats, activated, nextKnown: !!rules.rotating?.[rule.calendar]?.[nq], nq });
    }
  }

  // Caps used this period
  for (const id of baseIds) {
    const def = rules.cards?.[id];
    (def?.rules || []).forEach((rule, idx) => {
      if (!rule.cap) return;
      const pool = poolKey(id, rule, idx);
      const used = spentInPeriod(spend, { cardId: id, pool, period: rule.cap.period }, now);
      if (used > 0) alerts.push({ type: 'cap', id, used, cap: rule.cap.amount, period: rule.cap.period, rate: rule.rate });
    });
    if (def?.threshold) {
      const used = spentInPeriod(spend, { cardId: id, period: def.threshold.period }, now);
      alerts.push({ type: 'threshold', id, used, plan: !!choices?.[id]?.plan, ...def.threshold });
    }
  }
  return alerts;
}
