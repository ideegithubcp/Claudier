// Run: node --test tests/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { rankWallet, walletAlerts, periodKey } from '../js/engine.js';

const rules = JSON.parse(readFileSync(new URL('../rules.json', import.meta.url)));
const vendors = JSON.parse(readFileSync(new URL('../vendors.json', import.meta.url))).vendors;
const V = n => vendors.find(v => v.names.includes(n));

const ids = ['bofa_custom', 'apple', 'wf_active', 'wf_auto', 'bilt_blue', 'amex_bce', 'amex_gold', 'citi_costco',
  'citi_cc', 'citi_att', 'citi_simp', 'cfu', 'chase_amazon', 'ashley', 'sams', 'amazon_store', 'dcu', 'discover',
  'c1_qs', 'usb_shield', 'usb_cash', 'c1_qs#vimala', 'wf_active#vimala', 'cfu#vimala'];
const wallet = (meta = {}) => ids.map(id => ({ id, baseId: id.split('#')[0], name: id, meta: meta[id] || (id.includes('#') ? { owner: 'Vimala' } : {}) }));
const NOV = new Date(2026, 10, 29);
const JAN = new Date(2027, 0, 10);
const APR27 = new Date(2027, 3, 10);
const ctx = (extra = {}) => ({ rules, choices: {}, spend: [], now: NOV, ...extra });
const top = (r) => r.ranked[0];

test('Gold retired: grocery goes to Citi Custom Cash 5%', () => {
  const r = rankWallet(wallet({ amex_gold: { retired: true } }), V('publix'), ctx());
  assert.equal(top(r).baseId, 'citi_cc');
  assert.equal(top(r).pct, 5);
  assert.ok(!r.ranked.some(x => x.baseId === 'amex_gold'));
});

test('Custom Cash cap exhausted → falls back to Blue Cash Everyday 3%', () => {
  const spend = [{ id: 'citi_cc', pool: 'citi_cc:0', amount: 500, ts: NOV.getTime() }];
  const r = rankWallet(wallet({ amex_gold: { retired: true } }), V('publix'), ctx({ spend }));
  assert.equal(top(r).baseId, 'amex_bce');
  assert.equal(top(r).pct, 3);
});

test('Partial cap blends the rate for a large purchase', () => {
  const spend = [{ id: 'citi_cc', pool: 'citi_cc:0', amount: 400, ts: NOV.getTime() }];
  const r = rankWallet(wallet({ amex_gold: { retired: true } }), V('publix'), ctx({ spend, amount: 200 }));
  const cc = r.ranked.find(x => x.baseId === 'citi_cc');
  assert.equal(cc.pct, 3); // $100 at 5% + $100 at 1% = 3%
});

test('Walmart is not grocery for bonus purposes', () => {
  const r = rankWallet(wallet({ amex_gold: { retired: true } }), V('walmart'), ctx());
  assert.equal(top(r).pct, 2);
});

test('Costco: only Visa cards eligible; Citi Costco is not best for Costco purchases vs 2% flat', () => {
  const r = rankWallet(wallet(), V('costco'), ctx());
  assert.ok(r.ineligible.some(x => x.baseId === 'amex_bce'));
  assert.ok(r.ineligible.some(x => x.baseId === 'citi_cc'));
  assert.ok(r.ranked.every(x => rules.cards[x.baseId].network === 'Visa'));
});

test('Costco gas → Citi Costco 5%', () => {
  const r = rankWallet(wallet(), V('costco gas'), ctx());
  assert.equal(top(r).baseId, 'citi_costco');
  assert.equal(top(r).pct, 5);
});

test('Dining in Q4 2026: Discover 5% only once activated', () => {
  const w = wallet({ amex_gold: { retired: true } });
  const off = rankWallet(w, V('olive garden'), ctx());
  assert.notEqual(top(off).baseId, 'discover');
  assert.ok(off.ranked.find(x => x.baseId === 'discover').notes.some(n => /Activate/.test(n)));
  const on = rankWallet(w, V('olive garden'), ctx({ choices: { discover: { activated: { '2026-Q4': true } } } }));
  assert.equal(top(on).baseId, 'discover');
});

test('Utilities: US Bank Cash+ 5% on home utilities (default choice)', () => {
  const r = rankWallet(wallet(), V('ouc'), ctx());
  assert.equal(top(r).baseId, 'usb_cash');
  assert.equal(top(r).pct, 5);
});

test('Amazon: Prime Visa 5%, Amazon Store card eligible only at Amazon', () => {
  const r = rankWallet(wallet(), V('amazon'), ctx());
  assert.equal(r.ranked[0].pct, 5);
  const g = rankWallet(wallet(), V('publix'), ctx());
  assert.ok(g.ineligible.some(x => x.baseId === 'amazon_store'));
});

test('Spouse instances are merged into one result with owners', () => {
  const r = rankWallet(wallet(), V('cvs'), ctx());
  const cfu = r.ranked.find(x => x.baseId === 'cfu');
  assert.deepEqual(cfu.owners, ['Vimala']);
  assert.equal(r.ranked.filter(x => x.baseId === 'cfu').length, 1);
});

test('After Sapphire Reserve, UR points are valued higher', () => {
  const w = [...wallet({ amex_gold: { retired: true } }), { id: 'chase_csr', baseId: 'chase_csr', name: 'CSR', meta: {} }];
  const r = rankWallet(w, V('cvs'), { ...ctx(), rules: { ...rules, cards: { ...rules.cards, chase_csr: { currency: 'UR', network: 'Visa', base: 1, rules: [] } } } });
  const cfu = r.ranked.find(x => x.baseId === 'cfu');
  assert.equal(cfu.pct, 4.5);
});

test('AT&T $1K plan adds 2% until the threshold is met', () => {
  const choices = { citi_att: { plan: true } };
  const r = rankWallet(wallet(), V('target'), ctx({ choices }));
  const att = r.ranked.find(x => x.baseId === 'citi_att');
  assert.equal(att.pct, 3);
  const spend = [{ id: 'citi_att', amount: 1000, ts: NOV.getTime() }];
  const r2 = rankWallet(wallet(), V('target'), ctx({ choices, spend }));
  assert.equal(r2.ranked.find(x => x.baseId === 'citi_att').pct, 1);
});

test('No-reward cards are never ranked', () => {
  const r = rankWallet(wallet(), V('publix'), ctx());
  for (const id of ['dcu', 'citi_simp', 'ashley', 'usb_shield']) assert.ok(!r.ranked.some(x => x.baseId === id), id);
});

test('Keep-alive alert clears once charged this month', () => {
  const w = wallet({ dcu: { keepAlive: true }, 'c1_qs#vimala': { owner: 'Vimala', keepAlive: true } });
  const a = walletAlerts(w, ctx({ keepAlive: { dcu: NOV.getTime() } }));
  const ka = a.filter(x => x.type === 'keepalive');
  assert.equal(ka.length, 2);
  assert.equal(ka.find(x => x.card.id === 'dcu').done, true);
  assert.equal(ka.find(x => x.card.id === 'c1_qs#vimala').done, false);
});

test('Unknown rotating quarter is flagged, not guessed', () => {
  const a = walletAlerts(wallet(), ctx({ now: APR27 }));
  const rot = a.find(x => x.type === 'rotating');
  assert.equal(rot.cats, undefined);
  assert.equal(periodKey('quarter', APR27), '2027-Q2');
});

test('Ties prefer an uncapped card (Costco: Citi Costco over BofA quarterly bucket)', () => {
  const r = rankWallet(wallet(), V('costco'), ctx());
  assert.equal(top(r).pct, 2);
  assert.notEqual(top(r).baseId, 'bofa_custom');
});

test('Capital One Savor (ex-Quicksilver) earns 3% dining, not at Walmart', () => {
  const w = [...wallet({ amex_gold: { retired: true } }).filter(c => c.id !== 'c1_qs'), { id: 'c1_savorone', baseId: 'c1_savorone', name: 'Savor', meta: {} }];
  const d = rankWallet(w, V('olive garden'), ctx()).ranked.find(x => x.baseId === 'c1_savorone');
  assert.equal(d.pct, 3);
  const wm = rankWallet(w, V('walmart'), ctx()).ranked.find(x => x.baseId === 'c1_savorone');
  assert.equal(wm.pct, 1);
});

test('Discover Q1 2027: 5% grocery once activated (beats Custom Cash only after its cap)', () => {
  const JAN27 = new Date(2027, 0, 15);
  const choices = { discover: { activated: { '2027-Q1': true } } };
  const r = rankWallet(wallet({ amex_gold: { retired: true } }), V('home depot'), ctx({ now: JAN27, choices }));
  assert.equal(top(r).baseId, 'discover');
  assert.equal(top(r).pct, 5);
  const off = rankWallet(wallet({ amex_gold: { retired: true } }), V('home depot'), ctx({ now: JAN27 }));
  assert.ok(off.ranked.find(x => x.baseId === 'discover').notes.some(n => /Activate 2027-Q1/.test(n)));
});
