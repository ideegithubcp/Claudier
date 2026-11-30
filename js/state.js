import { loadS } from './storage.js';

const _ids = loadS('sr_wallet', []);
export const state = {
  CARD_CATALOG: [],
  VENDOR_DB: [],
  DATA_META: {},
  myCardIds: _ids,
  customCards: loadS('sr_custom', []),
  cardOverrides: loadS('sr_card_overrides', {}),
  RULES: null,                                   // rules.json (optimizer engine)
  choices: loadS('sr_choices', {}),              // user's category picks per card
  cardMeta: loadS('sr_card_meta', {}),           // {walletId: {owner, keepAlive, retired}}
  spend: loadS('sr_spend', []),                  // [{id, pool, amount, ts, vendor}] — for caps
  keepAlive: loadS('sr_keepalive', {}),          // {walletId: ts of last keep-alive charge}
  walletFilter: 'All',
  modalSelected: new Set(_ids),
  customCatSelection: new Set(),
  editingCustomId: null,
  editingCatalogId: null,
  editCatSelection: new Set(),
  toastTimer: null,
  deferredPrompt: null,
};
