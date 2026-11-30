# SwipeRight — Card Optimizer

## What this project is
A PWA credit card optimizer. User enters a vendor name (or uses GPS nearby)
and gets ranked card recommendations from their personal wallet.

## File structure
- index.html       — HTML shell only (no inline CSS or JS)
- app.css          — all styles
- js/app.js        — entry point, window.* bindings, init (ES module)
- js/config.js     — GOOGLE_PLACES_API_KEY, constants
- js/storage.js    — loadS / saveS (localStorage helpers)
- js/state.js      — shared mutable state object
- js/data.js       — loadData, refreshData, setDataStatus, checkAutoRefresh
- js/search.js     — fuzzy search, renderResults, buildQuick, quickPick
- js/places.js     — GPS, Google Maps JS API, fetchNearbyPlaces
- js/wallet.js     — wallet render, add/remove/export/import, modals
- js/overrides.js  — catalog card override modal
- js/ui.js         — toast, switchTab, clock, PWA install, helpers
- js/engine.js     — optimizer engine (pure, no DOM): ranks wallet cards from rules.json
- js/optimize.js   — UI glue for the engine: ranked results, spend logging, choices, card meta
- js/stats.js      — Insights: Optimizer alerts + category picks, best-card matrix, usage
- cards.json       — card catalog (107 cards; display info: name, AF, color, tip)
- rules.json       — machine-readable earn rules for wallet cards (rates, caps, choice/rotating/top categories, thresholds, point values)
- vendors.json     — vendor DB with fuzzy search support; `tags` refine category (Superstore, Wholesale, FastFood, HomeUtilities…)
- tests/engine.test.mjs — engine tests: `node --test tests/engine.test.mjs`
- sw.js            — service worker (cache v8, network-first for HTML+JSON)
- manifest.json    — PWA manifest

## Key architecture decisions
- No build step, no npm — native ES modules (type="module"), deploys to GitHub Pages via .github/workflows/deploy.yml
- ⚠ deploy.yml runs on pushes to main AND feature/** — a push to any feature/ branch goes to production. Use other branch names (e.g. fix/…, smart-…) for work in progress and merge via PR.
- localStorage for wallet (sr_wallet, sr_custom, sr_card_overrides)
- Fuzzy search: trigram similarity + Levenshtein distance (norm() function)
- Card overrides: user edits stored in sr_card_overrides, survive data refresh
- Google Places API key set in GOOGLE_PLACES_API_KEY constant in index.html
- Service worker cache name: swiperight-v16 (bump when ASSETS change)

## Optimizer engine (v4.3)
- Recommendations for wallet cards come from rules.json, not from vendors.json `recs` (recs are still shown for cards you don't own)
- Effective return % = rate × currency cpp (UR auto-boosts to 1.5¢ when a Sapphire card is in the wallet), plus threshold bonuses
- Caps tracked per calendar month/quarter/year from logged spend (sr_spend); a purchase amount blends bonus/base when it crosses a cap
- User picks: US Bank Cash+ (2×5% + 2%), BofA Customized Cash (3%), Citi Custom Cash target, Discover activation — stored in sr_choices
- Discover calendar lives in rules.json → rotating.discover; add each new quarter when announced (the app flags missing quarters)
- Merchant acceptance (Costco = Visa only) and store-only cards (Amazon Store) are excluded per merchant
- Wallet ids may have an instance suffix (`c1_qs#vimala`) for a second holder; sr_card_meta holds {owner, keepAlive, retired}
- Retired cards stay in the wallet but are never recommended; keep-alive cards get a monthly reminder in Insights
- To model a new card: add it to rules.json → cards, then add a test

## Data model
- CARD_CATALOG: loaded from cards.json at runtime
- myCardIds: array of card IDs the user owns (from catalog)
- customCards: user-added cards not in catalog (stored as objects)
- cardOverrides: {cardId: {af, earn, tip, cats}} — user corrections to catalog cards
- VENDOR_DB: loaded from vendors.json, each entry has names[], cat, icon, recs[]

## Current version: v4.3
Annual fees are current as of June 2026:
- Amex Gold: $325 (raised from $250 in Oct 2024)
- Amex Platinum: $895 (raised from $695 in Jan 2026)
- Chase Sapphire Reserve: $795 (raised from $550 in June 2025)
- Capital One Venture X: $395

## GitHub repo
https://github.com/ideegithubcp/Claudier
Default branch: main (deploys to GitHub Pages; Netlify/Cloudflare are no longer used)